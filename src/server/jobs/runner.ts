/**
 * 定時の処理の仕組み（1分ごと）。二重に実行しないよう、実行した記録を JobRun に残す
 */
import type { Db } from "../db.js";
import type { Clock } from "../clock.js";
import { gradePromotionJob } from "./grade-promotion.js";
import { enqueueReminders } from "./reminders.js";
import { deliverPending } from "../notify/outbox.js";
import type { Mailer } from "../notify/mailer.js";
import type { LineClient } from "../line/client.js";
import type { FileStore } from "../attachments/store.js";
import { purgeAttachments } from "../attachments/service.js";
import { enqueueChatUnread } from "../chat/unread-notify.js";

/**
 * 定時の処理。サーバーの中で1分ごとに「今やるべき処理」を確かめて実行する。
 * 実行した記録（JobRun）を key で残すので、再起動しても二重に実行しない。
 */
export interface Job {
  name: string;
  /** 今やるべきなら、その回の key（例: grade-promotion:2027）。なければ null */
  due(now: Date): string | null;
  /** 処理の本体。記録と同じトランザクションで動かす。結果の要約を返す */
  run(tx: Tx, now: Date): Promise<unknown>;
}
export type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

export const JOBS: Job[] = [gradePromotionJob];

export async function runDueJobs(db: Db, now: Date, jobs: Job[] = JOBS) {
  const ran: string[] = [];
  for (const job of jobs) {
    const key = job.due(now);
    if (!key) continue;
    if (await db.jobRun.findUnique({ where: { key } })) continue;
    try {
      await db.$transaction(async (tx) => {
        // 先に記録を作る（同時に2つ動いても、片方は key の重複で失敗して取り消される）
        await tx.jobRun.create({ data: { key, ranAt: now } });
        const summary = await job.run(tx, now);
        await tx.jobRun.update({ where: { key }, data: { summary: JSON.stringify(summary ?? null) } });
      });
      ran.push(key);
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") continue; // ほかで実行済み
      throw e;
    }
  }
  return ran;
}

/**
 * 1分ごとに実行する（本番・開発のサーバーで使う。テストでは中の関数を直接呼ぶ）。
 * 返り値の kick() を呼ぶと、すぐに1回実行する（確定のメールを待たせないため）。
 */
export function startJobScheduler(
  db: Db,
  clock: Clock,
  mailer: Mailer,
  line: LineClient,
  opts: { appUrl?: string; log: (msg: string, err?: unknown) => void; store?: FileStore },
) {
  const { log } = opts;
  let running = false;
  let again = false;
  const tick = async (): Promise<void> => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      const now = clock();
      const ran = await runDueJobs(db, now);
      for (const key of ran) log(`定時の処理を実行しました: ${key}`);
      await enqueueReminders(db, now, opts.appUrl);
      await enqueueChatUnread(db, now, opts.appUrl);
      const sent = await deliverPending(db, mailer, now, line, (m) => log(m));
      if (sent > 0) log(`通知を${sent}通送りました`);
      if (opts.store) {
        const purged = await purgeAttachments(db, opts.store, now);
        if (purged > 0) log(`保存期間を過ぎた添付を${purged}件消しました`);
      }
    } catch (e) {
      log("定時の処理でエラーが起きました", e);
    } finally {
      running = false;
      if (again) {
        again = false;
        void tick();
      }
    }
  };
  void tick();
  const timer = setInterval(tick, 60_000);
  return { stop: () => clearInterval(timer), kick: () => void tick() };
}
