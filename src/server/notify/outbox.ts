/**
 * 通知の送信待ち（NotificationLog）。予定に入れる（enqueue）と、送る（deliverPending）。
 * LINE で送れなければメールに切り替える。送った結果は管理画面の「通知の記録」で見られる
 */
import type { Db } from "../db.js";
import type { Mailer } from "./mailer.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { effectivePref, notifyGroupOf, type NotifyPrefs } from "../../shared/notify-prefs.js";
import { LineApiError, notConfiguredLine, retryKeyOf, type LineClient } from "../line/client.js";

export interface OutboxItem {
  kind: string;
  /** 同じ key の通知は二度送らない */
  dedupeKey: string;
  userId?: string | null;
  /** メールの宛先（LINE で送るときも、送れなかったときの送り先として持つ） */
  to: string;
  subject: string;
  text: string;
  /** LINE と連携していれば LINE で送る通知か（仕様書「通知」の表。連携していなければメール） */
  preferLine?: boolean;
  /** 塾長あて（userId を持たない）。LINE は塾長（管理者のトップの講師）の連携先に送る */
  toAdmin?: boolean;
}

/** 送るまでに何回まで試すか */
export const MAX_ATTEMPTS = 3;

/**
 * 送る予定として記録する（同じ key がすでにあれば何もしない）。新しく入った数を返す。
 * 宛先の人が決めた受け取り方（通知の種類ごとのメール・LINE の ON・OFF、`src/shared/notify-prefs.ts`）に従う。
 * - LINE が ON: LINE と連携していれば LINE。連携していなければ（メールが OFF でも）メール
 * - メールが ON: メール（LINE と両方 ON なら両方）
 * - 両方 OFF: 送らない
 * 本人が変えていない種類は塾の決まりのとおり（preferLine の通知は LINE、ほかはメール）。
 * 塾長あて（toAdmin）は、塾長（管理者のトップの講師）の受け取り方に従う。
 */
export async function enqueue(db: Db, items: OutboxItem[], now: Date = new Date()): Promise<number> {
  if (items.length === 0) return 0;
  const ids = [...new Set(items.map((i) => i.userId).filter((x): x is string => !!x))];
  const users = new Map((await db.user.findMany({ where: { id: { in: ids } } })).map((u) => [u.id, u]));
  // 塾長（管理者のトップに設定された講師）。LINE が未連携なら4桁のシステム管理者の LINE
  let head: { prefs: NotifyPrefs | null; line: string | null } = { prefs: null, line: null };
  if (items.some((i) => i.toAdmin)) {
    const s = await db.appSettings.findUnique({ where: { id: 1 }, include: { headAdmin: true } });
    head = {
      prefs: (s?.headAdmin?.notifyPrefs as NotifyPrefs | undefined) ?? null,
      line: s?.headAdmin?.lineUserId ?? (await db.user.findFirst({ where: { role: "ADMIN" } }))?.lineUserId ?? null,
    };
  }

  const rows: Prisma.NotificationLogCreateManyInput[] = [];
  for (const i of items) {
    const user = i.userId ? users.get(i.userId) : undefined;
    const lineTo = i.toAdmin ? head.line : (user?.lineUserId ?? null);
    const group = notifyGroupOf(i.kind, !!i.preferLine);
    let wantLine: boolean;
    let wantEmail: boolean;
    if (!group) {
      // 選べない通知（メールアドレス変更の確認など）は今までどおり
      wantLine = !!i.preferLine;
      wantEmail = !i.preferLine;
    } else {
      const pref = effectivePref(i.toAdmin ? head.prefs : ((user?.notifyPrefs as NotifyPrefs | undefined) ?? null), group);
      // チャットの未読は、メールの段（24時間）と LINE の段（48時間）を別々に切り替える
      wantLine = pref.line && i.kind !== "CHAT_UNREAD_EMAIL";
      wantEmail = pref.email && i.kind !== "CHAT_UNREAD_LINE";
    }
    const base = { kind: i.kind, userId: i.userId ?? null, toEmail: i.to, subject: i.subject, body: i.text, createdAt: now };
    const viaLine = wantLine && !!lineTo;
    if (viaLine) rows.push({ ...base, dedupeKey: i.dedupeKey, channel: "LINE", toLineUserId: lineTo });
    if (wantEmail || (wantLine && !lineTo)) {
      if (i.to) rows.push({ ...base, dedupeKey: viaLine ? `${i.dedupeKey}:email` : i.dedupeKey, channel: "EMAIL", toLineUserId: null });
    }
  }
  if (rows.length === 0) return 0;
  const r = await db.notificationLog.createMany({ data: rows, skipDuplicates: true });
  return r.count;
}

/** LINE からメールに切り替えた記録だけを残す（メールの失敗の記録は、送れたら消す） */
const lineNote = (error: string | null) => (error?.startsWith("LINE") ? error.split(" / ")[0]! : null);

/** LINE で送る文面（件名＋本文。メール向けの言い回しを直す） */
export const lineText = (subject: string, body: string) => `${subject}\n\n${body}`.replace("※このメールは", "※このメッセージは");

/**
 * 送る前のものを送る。
 * - メール: 失敗したら次の機会にもう一度（最大3回）。Gmail が未設定なら送らず「NOT_CONFIGURED」
 * - LINE: LINE 側の一時的な不調なら次の機会にもう一度（最大3回）。月の上限（429）・ブロックなどで送れないとき、
 *   3回失敗したとき、LINE が未設定になったときは、メールで送り直す
 */
export async function deliverPending(db: Db, mailer: Mailer, now: Date, line: LineClient = notConfiguredLine, warn: (msg: string) => void = () => {}) {
  const pending = await db.notificationLog.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 100 });
  let sent = 0;
  for (const n of pending) {
    let row = n;
    if (n.channel === "LINE") {
      let fallback: string | null = null;
      if (!line.configured || !n.toLineUserId) fallback = "LINE が設定されていないため、メールで送ります";
      else {
        try {
          await line.push(n.toLineUserId, lineText(n.subject, n.body), retryKeyOf(n.id));
          await db.notificationLog.update({ where: { id: n.id }, data: { status: "SENT", sentAt: now, attempts: n.attempts + 1, error: null } });
          sent++;
          continue;
        } catch (e) {
          const attempts = n.attempts + 1;
          const msg = String((e as Error).message ?? e).slice(0, 400);
          const retryable = e instanceof LineApiError ? e.retryable : true;
          // 宛先や本文は残さず、通知の種類と LINE の答えだけをログに残す
          warn(`LINE で送れませんでした（${n.kind}、${attempts}回目）: ${msg}`);
          if (retryable && attempts < MAX_ATTEMPTS) {
            await db.notificationLog.update({ where: { id: n.id }, data: { attempts, error: msg } });
            continue;
          }
          fallback = `LINE で送れなかったため、メールで送ります（${msg}）`;
        }
      }
      if (!n.toEmail) {
        await db.notificationLog.update({ where: { id: n.id }, data: { status: "FAILED", attempts: n.attempts + 1, error: `${fallback}。メールアドレスがありません` } });
        continue;
      }
      row = await db.notificationLog.update({ where: { id: n.id }, data: { channel: "EMAIL", attempts: 0, error: fallback } });
    }

    if (!mailer.configured) {
      await db.notificationLog.update({ where: { id: row.id }, data: { status: "NOT_CONFIGURED" } });
      continue;
    }
    try {
      await mailer.send({ to: row.toEmail, subject: row.subject, text: row.body });
      await db.notificationLog.update({ where: { id: row.id }, data: { status: "SENT", sentAt: now, attempts: row.attempts + 1, error: lineNote(row.error) } });
      sent++;
    } catch (e) {
      const attempts = row.attempts + 1;
      const note = lineNote(row.error);
      const prev = note ? `${note} / ` : "";
      await db.notificationLog.update({
        where: { id: row.id },
        data: { status: attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING", attempts, error: (prev + String((e as Error).message ?? e)).slice(0, 500) },
      });
    }
  }
  return sent;
}
