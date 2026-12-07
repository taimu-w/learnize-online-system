/**
 * 塾長のパスワードを再設定する（塾長がパスワードを忘れたとき、開発者が使う）。
 * 使い方: DATABASE_URL を本番に向けて
 *   npm run admin:set-password -- 新しいパスワード
 */
import "dotenv/config";
import { createDb } from "../src/server/db.js";
import { hashPassword } from "../src/server/auth/password.js";

const password = process.argv[2];
if (!password) {
  console.error("使い方: npm run admin:set-password -- 新しいパスワード");
  process.exit(1);
}
const db = createDb(process.env.DATABASE_URL!);
const res = await db.user.updateMany({
  where: { role: "ADMIN" },
  data: { passwordHash: await hashPassword(password), failedLoginCount: 0, lockedUntil: null },
});
console.log(res.count > 0 ? "塾長のパスワードを再設定しました" : "塾長がまだ登録されていません（アプリを一度起動してください）");
await db.$disconnect();
