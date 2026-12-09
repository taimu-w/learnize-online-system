import type { Db } from "../db.js";
import type { Mailer } from "./mailer.js";
import { emailAllowed } from "../../shared/notification-kinds.js";

export interface OutboxItem {
  kind: string;
  /** 同じ key の通知は二度送らない */
  dedupeKey: string;
  userId?: string | null;
  to: string;
  subject: string;
  text: string;
}

/** 送るまでに何回まで試すか */
export const MAX_ATTEMPTS = 3;

/**
 * 送る予定として記録する（同じ key がすでにあれば何もしない）。新しく入った数を返す。
 * 管理画面でメールをOFFにした種類（または全体OFF）は記録もしない。
 */
export async function enqueue(db: Db, items: OutboxItem[], now: Date = new Date()): Promise<number> {
  if (items.length === 0) return 0;
  const sw = await db.appSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  const rows = items.filter((i) => i.to && emailAllowed(sw, i.kind));
  if (rows.length === 0) return 0;
  const r = await db.notificationLog.createMany({
    data: rows.map((i) => ({
      kind: i.kind,
      dedupeKey: i.dedupeKey,
      userId: i.userId ?? null,
      toEmail: i.to,
      subject: i.subject,
      body: i.text,
      createdAt: now,
    })),
    skipDuplicates: true,
  });
  return r.count;
}

/**
 * 送る前のものを送る。失敗したら次の機会にもう一度（最大3回）。
 * Gmail が未設定なら送らず「NOT_CONFIGURED」にする（後から設定しても、古い通知はまとめて送らない）。
 * 送る前に管理画面でメールをOFFにした種類は送らず「SWITCHED_OFF」にする。
 */
export async function deliverPending(db: Db, mailer: Mailer, now: Date) {
  const pending = await db.notificationLog.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 100 });
  if (pending.length === 0) return 0;
  const sw = await db.appSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  let sent = 0;
  for (const n of pending) {
    if (!emailAllowed(sw, n.kind)) {
      await db.notificationLog.update({ where: { id: n.id }, data: { status: "SWITCHED_OFF" } });
      continue;
    }
    if (!mailer.configured) {
      await db.notificationLog.update({ where: { id: n.id }, data: { status: "NOT_CONFIGURED" } });
      continue;
    }
    try {
      await mailer.send({ to: n.toEmail, subject: n.subject, text: n.body });
      await db.notificationLog.update({ where: { id: n.id }, data: { status: "SENT", sentAt: now, attempts: n.attempts + 1, error: null } });
      sent++;
    } catch (e) {
      const attempts = n.attempts + 1;
      await db.notificationLog.update({
        where: { id: n.id },
        data: { status: attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING", attempts, error: String((e as Error).message ?? e).slice(0, 500) },
      });
    }
  }
  return sent;
}
