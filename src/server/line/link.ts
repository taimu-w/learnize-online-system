/**
 * LINE との連携: 連携コードの発行、Webhook（友だち追加・コードの受け取り・ブロック）の処理
 */
import { randomInt } from "node:crypto";
import type { Db } from "../db.js";
import { fullName } from "../../shared/names.js";
import type { LineClient } from "./client.js";
import { HOUR_MS, MINUTE_MS } from "../../shared/time.js";

/** Webhook の受け取りの記録（設定の確認に使う。サーバーを再起動すると消える） */
export const webhookStatus = { lastOkAt: null as Date | null, lastBadSignatureAt: null as Date | null };

/** 連携コードの有効期間 */
export const LINK_CODE_MINUTES = 30;
/** 同じ LINE から間違ったコードを何回まで受け付けるか（1時間あたり）。他人のコードを当てずっぽうで試されないように */
const MAX_WRONG_PER_HOUR = 5;

/** 連携コード（6桁）を出す。前のコードは使えなくなる */
export async function issueLinkCode(db: Db, userId: string, now: Date) {
  const expiresAt = new Date(now.getTime() + LINK_CODE_MINUTES * MINUTE_MS);
  await db.lineLinkCode.deleteMany({ where: { OR: [{ userId }, { expiresAt: { lt: now } }] } });
  for (let i = 0; i < 20; i++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    try {
      await db.lineLinkCode.create({ data: { code, userId, expiresAt, createdAt: now } });
      return { code, expiresAt };
    } catch (e) {
      if ((e as { code?: string }).code !== "P2002") throw e; // 同じコードが使用中なら作り直す
    }
  }
  throw new Error("連携コードを作れませんでした");
}

export async function unlinkLine(db: Db, userId: string) {
  await db.user.update({ where: { id: userId }, data: { lineUserId: null, lineLinkedAt: null } });
}

/** Webhook のイベント（使う部分だけ） */
export interface LineEvent {
  type: string;
  replyToken?: string;
  source?: { type?: string; userId?: string };
  message?: { type?: string; text?: string };
}

export const MSG = {
  linked: (name: string) => `${name}さんのLINEと連携しました。\nこれから、日程の確定や提出のお願いなどのお知らせがこのLINEに届きます。\n解除するときは、アプリの「LINE連携」から解除してください。`,
  wrongCode: "コードが違うか、有効期限（30分）が切れています。\nアプリの「LINE連携」で新しいコードを出して、6桁の数字だけを送ってください。",
  tooMany: "間違ったコードが続いたため、しばらく受け付けません。1時間ほどたってから、アプリで新しいコードを出して送ってください。",
  guide: "友だち追加ありがとうございます。\nこのアカウントは塾からのお知らせ専用です。\n\n連携するには、アプリの「LINE連携」に表示される6桁のコードを、このトークに送ってください。",
  notifyOnly: "このアカウントは塾からのお知らせ専用のため、メッセージにはお返事できません。ご連絡は管理者へお願いします。\n\n連携するときは、アプリに表示される6桁のコードを送ってください。",
};

/** 全角の数字・空白を半角にそろえる */
const normalize = (s: string) => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\s　-]/g, "");

/**
 * Webhook のイベントを処理する
 * - 友だち追加: 連携の案内を返す
 * - 6桁のコード: 有効なら、その人のアカウントと LINE を結びつける（ほかの人に結びついていたら付け替える）
 * - ブロック（unfollow）: 連携を外す（以後はメールで届く）
 */
export function lineWebhookHandler(db: Db, line: LineClient, clock: () => Date, warn: (msg: string) => void = () => {}) {
  const wrong = new Map<string, number[]>();

  async function reply(e: LineEvent, text: string) {
    // 返事に失敗しても連携の処理は止めない。原因（アクセストークンの誤りなど）が分かるようにログに残す
    if (e.replyToken) await line.reply(e.replyToken, text).catch((err: Error) => warn(`LINE の返事を送れませんでした: ${err.message}`));
  }

  async function handle(e: LineEvent) {
    const lineUserId = e.source?.type === "user" ? e.source.userId : undefined;
    if (!lineUserId) return;
    const now = clock();
    if (e.type === "unfollow") {
      await db.user.updateMany({ where: { lineUserId }, data: { lineUserId: null, lineLinkedAt: null } });
      return;
    }
    if (e.type === "follow") return reply(e, MSG.guide);
    if (e.type !== "message") return;
    if (e.message?.type !== "text") return reply(e, MSG.notifyOnly);

    const text = normalize(e.message.text ?? "");
    if (!/^\d{6}$/.test(text)) return reply(e, MSG.notifyOnly);

    const recent = (wrong.get(lineUserId) ?? []).filter((t) => t > now.getTime() - HOUR_MS);
    if (recent.length >= MAX_WRONG_PER_HOUR) return reply(e, MSG.tooMany);

    const code = await db.lineLinkCode.findUnique({ where: { code: text }, include: { user: true } });
    if (!code || code.expiresAt < now) {
      wrong.set(lineUserId, [...recent, now.getTime()]);
      return reply(e, MSG.wrongCode);
    }
    await db.$transaction([
      db.user.updateMany({ where: { lineUserId, NOT: { id: code.userId } }, data: { lineUserId: null, lineLinkedAt: null } }),
      db.user.update({ where: { id: code.userId }, data: { lineUserId, lineLinkedAt: now } }),
      db.lineLinkCode.delete({ where: { code: text } }),
    ]);
    wrong.delete(lineUserId);
    return reply(e, MSG.linked(fullName(code.user) || "管理者"));
  }

  return async (events: LineEvent[]) => {
    for (const e of events) await handle(e);
  };
}
