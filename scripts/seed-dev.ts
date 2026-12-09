/**
 * 開発用のダミーデータ（講師3人（うち101・102は管理者、101は塾長）、生徒10人、数学・英語）。実名は使わない。
 * 使い方: npm run db:seed （開発用DBにだけ使う）
 */
import "dotenv/config";
import { createDb } from "../src/server/db.js";
import { ensureAdmin } from "../src/server/auth/admin-bootstrap.js";
import { loadEnv } from "../src/server/env.js";
import { ensureDefaults } from "../src/server/bootstrap.js";

const env = loadEnv();
if (env.NODE_ENV === "production") throw new Error("本番では使えません");
const db = createDb(env.DATABASE_URL);
await ensureAdmin(db, env);

const kana = ["あおい", "いつき", "うみ", "えま", "おと", "かい", "きこ", "くう", "けい", "こはる"];
for (let i = 1; i <= 10; i++) {
  const code = String(i).padStart(2, "0");
  await db.user.upsert({
    where: { loginCode: code },
    update: {},
    create: {
      role: "STUDENT",
      loginCode: code,
      familyName: "生徒",
      givenName: String(i),
      familyNameKana: "せいと",
      givenNameKana: kana[i - 1]!,
      email: `student${code}@example.com`,
      student: { create: { grade: i <= 5 ? "高校1年" : "高校2年", school: "サンプル高校", track: i % 2 ? "理系" : "文系" } },
    },
  });
}
const tkana = ["いち", "に", "さん"];
for (let i = 1; i <= 3; i++) {
  const code = String(100 + i);
  await db.user.upsert({
    where: { loginCode: code },
    update: { isAdmin: i <= 2 },
    create: {
      role: "TEACHER",
      isAdmin: i <= 2,
      loginCode: code,
      familyName: "講師",
      givenName: String(i),
      familyNameKana: "こうし",
      givenNameKana: tkana[i - 1]!,
      email: `teacher${code}@example.com`,
    },
  });
}
await ensureDefaults(db);
// 講師101を塾長（管理者のトップ）にする
const head = await db.user.findUniqueOrThrow({ where: { loginCode: "101" } });
await db.appSettings.update({ where: { id: 1 }, data: { headAdminId: head.id } });
console.log("ダミーデータを入れました（生徒 01〜10: みょうじ せいと / 講師 101〜103: みょうじ こうし、101・102 は管理者、101 は塾長）");
await db.$disconnect();
