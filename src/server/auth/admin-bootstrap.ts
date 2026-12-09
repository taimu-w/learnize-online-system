/**
 * 起動時に4桁のシステム管理者を用意する（DBにいなければ、環境変数のログインコードと初期パスワードで作る）
 */
import type { Db } from "../db.js";
import type { Env } from "../env.js";
import { hashPassword } from "./password.js";

/**
 * システム管理者（4桁）を用意する。授業はしない。最初の管理者の講師を決めるためと非常用。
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
        familyName: "システム管理者",
      },
    });
  }
  // 以前の名前（「塾長」→「管理アカウント」）で作られていたら「システム管理者」に直す（2026-12-09）
  const oldName = existing.familyName === "塾長" || existing.familyName === "管理アカウント";
  if (existing.loginCode !== env.ADMIN_LOGIN_CODE || oldName) {
    return db.user.update({
      where: { id: existing.id },
      data: { loginCode: env.ADMIN_LOGIN_CODE, ...(oldName ? { familyName: "システム管理者" } : {}) },
    });
  }
  return existing;
}
