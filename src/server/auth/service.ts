/**
 * ログイン・初回登録・ロックの解除。生徒・講師はログインコード＋生年月日、管理者はログインコード＋パスワード。
 * 失敗が続いたら一定時間ロックする。仕様は docs/spec/02-auth.md
 */
import type { Db } from "../db.js";
import type { Clock } from "../clock.js";
import type { User } from "../../generated/prisma/client.js";
import { roleFromLoginCode } from "../../shared/roles.js";
import { birthDateToYmd, parseBirthDate, ymdToDate } from "../../shared/birthdate.js";
import { kanaMatches } from "../../shared/kana.js";
import { verifyPassword } from "./password.js";
import { createSession } from "./session.js";

/** 連続で何回間違えたらロックするか */
export const MAX_FAILED_ATTEMPTS = 10;
/** ロックする時間（30分） */
export const LOCK_DURATION_MS = 30 * 60 * 1000;

export type AuthResult =
  | { ok: true; user: User; token: string }
  | { ok: false; error: "INVALID_INPUT" | "INVALID_BIRTH_DATE" | "INVALID_CREDENTIALS" | "NEEDS_REGISTRATION" | "ALREADY_REGISTERED" }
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

/**
 * ログインする。管理者はパスワード、生徒・講師は生年月日（"YYYY-MM-DD" などの書き方）で確かめる。
 * 間違いは役割に関係なく数え、10回連続で30分ロックする。
 */
export async function login(
  db: Db,
  clock: Clock,
  input: { code: string; password?: string; birthDate?: string },
): Promise<AuthResult> {
  const role = roleFromLoginCode(input.code);
  if (!role) return { ok: false, error: "INVALID_INPUT" };
  // 生年月日の形がおかしいときは、失敗として数えずに入力を直してもらう
  const birthDate = role === "ADMIN" ? null : parseBirthDate(input.birthDate ?? "");
  if (role !== "ADMIN" && !birthDate) return { ok: false, error: "INVALID_BIRTH_DATE" };

  const user = await findByCode(db, input.code);
  if (!user) return { ok: false, error: "INVALID_CREDENTIALS" };

  const now = clock();
  if (isLocked(user, now)) return { ok: false, error: "LOCKED", lockedUntil: user.lockedUntil! };

  let matched: boolean;
  if (role === "ADMIN") {
    matched = !!user.passwordHash && (await verifyPassword(user.passwordHash, input.password ?? ""));
  } else {
    // 生年月日が無い＝初回登録がまだ（管理者がCSVなどで生年月日を入れていれば、初回登録なしでログインできる）
    if (!user.birthDate) return { ok: false, error: "NEEDS_REGISTRATION" };
    matched = birthDateToYmd(user.birthDate) === birthDate;
  }
  if (!matched) {
    const lockedUntil = await recordFailure(db, user, clock);
    return lockedUntil ? { ok: false, error: "LOCKED", lockedUntil } : { ok: false, error: "INVALID_CREDENTIALS" };
  }

  const fresh = await db.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, ...(user.registeredAt ? {} : { registeredAt: now }) },
  });
  const token = await createSession(db, user.id, clock);
  return { ok: true, user: fresh, token };
}

/**
 * 初回登録（生徒・講師）。ひらがなの名前（みょうじ・なまえ）を照合し、合えば生年月日を登録してログインする。
 * 次からはコード＋生年月日でログインする。
 * - 生年月日がすでに登録されている人は初回登録できない（なりすましで上書きできないように）
 * - ふりがなの間違いもログインの失敗として数える（10回で30分ロック）
 */
export async function registerFirstTime(
  db: Db,
  clock: Clock,
  input: { code: string; familyNameKana: string; givenNameKana: string; birthDate: string },
): Promise<AuthResult> {
  const role = roleFromLoginCode(input.code);
  if (role !== "STUDENT" && role !== "TEACHER") return { ok: false, error: "INVALID_INPUT" };
  const birthDate = parseBirthDate(input.birthDate);
  if (!birthDate) return { ok: false, error: "INVALID_BIRTH_DATE" };

  const user = await findByCode(db, input.code);
  if (!user) return { ok: false, error: "INVALID_CREDENTIALS" };

  const now = clock();
  if (isLocked(user, now)) return { ok: false, error: "LOCKED", lockedUntil: user.lockedUntil! };
  if (user.birthDate) return { ok: false, error: "ALREADY_REGISTERED" };

  const matched =
    kanaMatches(input.familyNameKana, user.familyNameKana) && kanaMatches(input.givenNameKana, user.givenNameKana);
  if (!matched) {
    const lockedUntil = await recordFailure(db, user, clock);
    return lockedUntil ? { ok: false, error: "LOCKED", lockedUntil } : { ok: false, error: "INVALID_CREDENTIALS" };
  }

  // 同時に2回送られても上書きしないよう、生年月日が空のときだけ入れる
  const r = await db.user.updateMany({
    where: { id: user.id, birthDate: null },
    data: { birthDate: ymdToDate(birthDate), registeredAt: now, failedLoginCount: 0, lockedUntil: null },
  });
  if (r.count === 0) return { ok: false, error: "ALREADY_REGISTERED" };
  const fresh = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  const token = await createSession(db, user.id, clock);
  return { ok: true, user: fresh, token };
}

/** 管理者による生徒・講師のロック解除 */
export async function unlockUser(db: Db, userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || user.role === "ADMIN") return false;
  await db.user.update({ where: { id: userId }, data: { failedLoginCount: 0, lockedUntil: null } });
  return true;
}
