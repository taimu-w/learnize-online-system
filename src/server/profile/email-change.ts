/**
 * メールアドレスの変更（マイページ）。
 * 新しいアドレスに6桁の確認コードを送り、そのコードを入れてはじめて変わる（届くことを確かめる）。
 * コードはハッシュだけを保存し、通知の記録にも残さない（人に見せないため）。
 */
import { createHash, randomInt } from "node:crypto";
import type { Db } from "../db.js";
import { AppError } from "../errors.js";
import type { Mailer } from "../notify/mailer.js";
import { enqueue } from "../notify/outbox.js";
import * as M from "../notify/messages.js";
import { EMAIL_RE } from "../../shared/email.js";
import { fullName } from "../../shared/names.js";
import { MINUTE_MS } from "../../shared/time.js";
import type { MyProfile } from "../../shared/profile-types.js";

/** 確認コードの有効時間（30分） */
export const EMAIL_CODE_TTL_MS = 30 * MINUTE_MS;
/** 確認コードを送り直せるまでの間隔（60秒） */
export const EMAIL_RESEND_INTERVAL_MS = MINUTE_MS;
/** 確認コードを何回間違えたら無効にするか */
export const EMAIL_CODE_MAX_ATTEMPTS = 5;

const hashCode = (userId: string, code: string) => createHash("sha256").update(`${userId}:${code}`).digest("hex");

interface Verification {
  newEmail: string;
  expiresAt: Date;
  sentAt: Date;
  attempts: number;
}

/** 確認を待っている変更（有効時間内で、間違えすぎていないもの）。無ければ null */
export function pendingEmailChange(v: Verification | null, now: Date): MyProfile["pendingEmail"] {
  if (!v || v.expiresAt <= now || v.attempts >= EMAIL_CODE_MAX_ATTEMPTS) return null;
  return {
    email: v.newEmail,
    expiresAt: v.expiresAt.toISOString(),
    resendAvailableAt: new Date(v.sentAt.getTime() + EMAIL_RESEND_INTERVAL_MS).toISOString(),
  };
}

/** 新しいメールアドレスに確認コードを送る（送り直しも同じ）。返すのはそろえたアドレス */
export async function startEmailChange(
  db: Db,
  mailer: Mailer,
  userId: string,
  rawEmail: string,
  now: Date,
  log: (msg: string, err: unknown) => void,
): Promise<string> {
  const email = rawEmail.normalize("NFKC").trim();
  if (!EMAIL_RE.test(email)) throw new AppError("メールアドレスの形が正しくありません", 400, "INVALID_EMAIL");
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { emailVerification: true } });
  if (email.toLowerCase() === (user.email ?? "").toLowerCase()) {
    throw new AppError("今のメールアドレスと同じです", 400, "SAME_EMAIL");
  }
  if (!mailer.configured) {
    throw new AppError("いまはメールを送れないため、変更できません。管理者に連絡してください", 503, "MAIL_NOT_CONFIGURED");
  }
  const prev = user.emailVerification;
  if (prev && now.getTime() - prev.sentAt.getTime() < EMAIL_RESEND_INTERVAL_MS) {
    throw new AppError("確認コードを送ったばかりです。1分ほど待ってからもう一度送ってください", 429, "TOO_SOON");
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const data = {
    newEmail: email,
    codeHash: hashCode(user.id, code),
    expiresAt: new Date(now.getTime() + EMAIL_CODE_TTL_MS),
    attempts: 0,
    sentAt: now,
  };
  await db.emailVerification.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
  try {
    // 確認コードは定時の処理を待たずにすぐ送る
    await mailer.send({ to: email, ...M.emailVerificationCode(fullName(user), code, EMAIL_CODE_TTL_MS / MINUTE_MS) });
  } catch (e) {
    await db.emailVerification.delete({ where: { userId: user.id } }).catch(() => undefined);
    log("確認コードのメールを送れませんでした", e);
    throw new AppError("確認コードのメールを送れませんでした。アドレスを確かめて、もう一度お試しください", 502, "SEND_FAILED");
  }
  return email;
}

/** 確認コードを確かめ、合えばメールアドレスを変える。返すのは新しいアドレス */
export async function verifyEmailChange(db: Db, userId: string, rawCode: string, now: Date): Promise<string> {
  const code = rawCode.normalize("NFKC").replace(/\s/g, "");
  const v = await db.emailVerification.findUnique({ where: { userId } });
  if (!v || v.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
    throw new AppError("確認を待っている変更がありません。もう一度メールアドレスを入れてください", 400, "NO_PENDING");
  }
  if (v.expiresAt <= now) {
    await db.emailVerification.delete({ where: { userId } });
    throw new AppError("確認コードの有効時間が過ぎました。もう一度メールアドレスを入れてください", 400, "EXPIRED");
  }
  if (hashCode(userId, code) !== v.codeHash) {
    const attempts = v.attempts + 1;
    if (attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
      await db.emailVerification.delete({ where: { userId } });
      throw new AppError("確認コードを続けて間違えたため、無効にしました。もう一度メールアドレスを入れてください", 400, "TOO_MANY_ATTEMPTS");
    }
    await db.emailVerification.update({ where: { userId }, data: { attempts } });
    throw new AppError(`確認コードが違います（あと${EMAIL_CODE_MAX_ATTEMPTS - attempts}回）`, 400, "WRONG_CODE");
  }

  const before = await db.user.findUniqueOrThrow({ where: { id: userId } });
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { email: v.newEmail } }),
    db.emailVerification.delete({ where: { userId } }),
  ]);
  // 前のアドレスに「変更しました」と知らせる（乗っ取りに気づけるように）。送るのは定時の処理
  if (before.email) {
    await enqueue(
      db,
      [
        {
          kind: "EMAIL_CHANGED",
          dedupeKey: `email-changed:${userId}:${now.getTime()}`,
          userId,
          to: before.email,
          ...M.emailChangedNotice(fullName(before), v.newEmail),
        },
      ],
      now,
    );
  }
  return v.newEmail;
}

/** 確認を待っている変更をやめる */
export async function cancelEmailChange(db: Db, userId: string) {
  await db.emailVerification.deleteMany({ where: { userId } });
}
