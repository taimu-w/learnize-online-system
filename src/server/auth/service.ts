import type { Db } from "../db.js";
import type { Clock } from "../clock.js";
import type { User } from "../../generated/prisma/client.js";
import { roleFromLoginCode } from "../../shared/roles.js";
import { kanaMatches } from "../../shared/kana.js";
import { hashPassword, verifyPassword } from "./password.js";
import { createSession } from "./session.js";

/** 連続で何回間違えたらロックするか */
export const MAX_FAILED_ATTEMPTS = 10;
/** ロックする時間（30分） */
export const LOCK_DURATION_MS = 30 * 60 * 1000;

export type AuthResult =
  | { ok: true; user: User; token: string }
  | { ok: false; error: "INVALID_INPUT" | "INVALID_CREDENTIALS" | "NEEDS_REGISTRATION" | "ALREADY_REGISTERED" }
  | { ok: false; error: "LOCKED"; lockedUntil: Date };

function isLocked(user: User, now: Date): boolean {
  return user.lockedUntil !== null && user.lockedUntil > now;
}

/** 失敗を1回数える。10回目でロックし、回数を0に戻す。ロックしたら解除日時を返す */
async function recordFailure(db: Db, user: User, clock: Clock): Promise<Date | null> {
  const updated = await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: { increment: 1 } },
  });
  if (updated.failedLoginCount >= MAX_FAILED_ATTEMPTS) {
    const lockedUntil = new Date(clock().getTime() + LOCK_DURATION_MS);
    await db.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil },
    });
    return lockedUntil;
  }
  return null;
}

async function findByCode(db: Db, code: string): Promise<User | null> {
  const role = roleFromLoginCode(code);
  if (!role) return null;
  const user = await db.user.findUnique({ where: { loginCode: code } });
  if (!user || user.role !== role) return null;
  return user;
}

/** コードとパスワードでログインする */
export async function login(db: Db, clock: Clock, code: string, password: string): Promise<AuthResult> {
  if (!roleFromLoginCode(code)) return { ok: false, error: "INVALID_INPUT" };
  const user = await findByCode(db, code);
  if (!user) return { ok: false, error: "INVALID_CREDENTIALS" };

  const now = clock();
  if (isLocked(user, now)) return { ok: false, error: "LOCKED", lockedUntil: user.lockedUntil! };
  if (!user.registeredAt || !user.passwordHash) return { ok: false, error: "NEEDS_REGISTRATION" };

  if (!(await verifyPassword(user.passwordHash, password))) {
    const lockedUntil = await recordFailure(db, user, clock);
    return lockedUntil ? { ok: false, error: "LOCKED", lockedUntil } : { ok: false, error: "INVALID_CREDENTIALS" };
  }

  const fresh = await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null },
  });
  const token = await createSession(db, user.id, clock);
  return { ok: true, user: fresh, token };
}

/**
 * 初回登録（生徒・講師）。ひらがなの名前を照合し、合えばパスワードを設定してログインする。
 * ふりがなの間違いもログインの失敗として数える（10回で30分ロック）。
 */
export async function registerFirstTime(
  db: Db,
  clock: Clock,
  input: { code: string; familyNameKana: string; givenNameKana: string; password: string },
): Promise<AuthResult> {
  const role = roleFromLoginCode(input.code);
  if (role !== "STUDENT" && role !== "TEACHER") return { ok: false, error: "INVALID_INPUT" };
  if (input.password.length === 0) return { ok: false, error: "INVALID_INPUT" };

  const user = await findByCode(db, input.code);
  if (!user) return { ok: false, error: "INVALID_CREDENTIALS" };

  const now = clock();
  if (isLocked(user, now)) return { ok: false, error: "LOCKED", lockedUntil: user.lockedUntil! };
  if (user.registeredAt) return { ok: false, error: "ALREADY_REGISTERED" };

  const matched =
    kanaMatches(input.familyNameKana, user.familyNameKana) && kanaMatches(input.givenNameKana, user.givenNameKana);
  if (!matched) {
    const lockedUntil = await recordFailure(db, user, clock);
    return lockedUntil ? { ok: false, error: "LOCKED", lockedUntil } : { ok: false, error: "INVALID_CREDENTIALS" };
  }

  const fresh = await db.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(input.password),
      registeredAt: now,
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  const token = await createSession(db, user.id, clock);
  return { ok: true, user: fresh, token };
}

/**
 * 塾長による生徒・講師のパスワードリセット。
 * 初回登録前の状態に戻し（ひらがな照合からやり直し）、ロックとログイン中のセッションも消す。
 */
export async function resetPassword(db: Db, userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || user.role === "ADMIN") return false;
  await db.$transaction([
    db.user.update({
      where: { id: userId },
      data: { passwordHash: null, registeredAt: null, failedLoginCount: 0, lockedUntil: null },
    }),
    db.session.deleteMany({ where: { userId } }),
  ]);
  return true;
}
