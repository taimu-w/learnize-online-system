/**
 * 起動時に塾長のアカウントを用意する（DBに塾長がいなければ、環境変数のログインコードと初期パスワードで作る）
 */
import type { Db } from "../db.js";
import type { Env } from "../env.js";
import { hashPassword } from "./password.js";

/**
 * 塾長アカウントを用意する。
 * - DBに塾長がいなければ、環境変数のコードと初期パスワードで作る
 * - いる場合、コードだけ環境変数に合わせる（パスワードは上書きしない。忘れたときは scripts/set-admin-password.ts）
 */
export async function ensureAdmin(db: Db, env: Pick<Env, "ADMIN_LOGIN_CODE" | "ADMIN_INITIAL_PASSWORD">) {
  const existing = await db.user.findFirst({ where: { role: "ADMIN" } });
  if (!existing) {
    return db.user.create({
      data: {
        role: "ADMIN",
        loginCode: env.ADMIN_LOGIN_CODE,
        passwordHash: await hashPassword(env.ADMIN_INITIAL_PASSWORD),
        registeredAt: new Date(),
        familyName: "塾長",
      },
    });
  }
  if (existing.loginCode !== env.ADMIN_LOGIN_CODE) {
    return db.user.update({ where: { id: existing.id }, data: { loginCode: env.ADMIN_LOGIN_CODE } });
  }
  return existing;
}
