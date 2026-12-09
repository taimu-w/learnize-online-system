/**
 * 起動時に4桁の管理アカウントを用意する（DBにいなければ、環境変数のログインコードと初期パスワードで作る）
 */
import type { Db } from "../db.js";
import type { Env } from "../env.js";
import { hashPassword } from "./password.js";

/**
 * 管理アカウント（4桁）を用意する。授業はしない。最初の管理者の講師を決めるためと非常用。
 * - DBにいなければ、環境変数のコードと初期パスワードで作る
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
        familyName: "管理アカウント",
      },
    });
  }
  if (existing.loginCode !== env.ADMIN_LOGIN_CODE || existing.familyName === "塾長") {
    // 以前は「塾長」という名前で作っていた（2026-12-09 から塾長は管理者のトップの講師）
    return db.user.update({
      where: { id: existing.id },
      data: { loginCode: env.ADMIN_LOGIN_CODE, ...(existing.familyName === "塾長" ? { familyName: "管理アカウント" } : {}) },
    });
  }
  return existing;
}
