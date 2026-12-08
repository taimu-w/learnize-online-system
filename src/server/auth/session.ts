/**
 * ログインのセッション（Cookie の sid と、DB の Session）
 */
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "../db.js";
import type { Clock } from "../clock.js";

export const SESSION_COOKIE = "sid";
/** セッションの有効期間（30日）。使うたびに延長する */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 残りがこれより短くなったら延長する */
const RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(db: Db, userId: string, clock: Clock): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.session.create({
    data: {
      id: hashToken(token),
      userId,
      expiresAt: new Date(clock().getTime() + SESSION_TTL_MS),
    },
  });
  return token;
}

/** トークンから利用者を引く。期限切れなら消して null */
export async function findSessionUser(db: Db, token: string, clock: Clock) {
  const id = hashToken(token);
  const session = await db.session.findUnique({ where: { id }, include: { user: true } });
  if (!session) return null;
  const now = clock();
  if (session.expiresAt <= now) {
    await db.session.delete({ where: { id } }).catch(() => undefined);
    return null;
  }
  if (session.expiresAt.getTime() - now.getTime() < RENEW_THRESHOLD_MS) {
    await db.session.update({
      where: { id },
      data: { expiresAt: new Date(now.getTime() + SESSION_TTL_MS) },
    });
  }
  return session.user;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.session.deleteMany({ where: { id: hashToken(token) } });
}
