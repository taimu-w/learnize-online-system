/**
 * 開発用のダミーデータ（講師3人、生徒10人、数学・英語）。実名は使わない。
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
  const code = String(100 + i);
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
  const code = String(i).padStart(2, "0");
  await db.user.upsert({
    where: { loginCode: code },
    update: {},
    create: {
      role: "TEACHER",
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
console.log("ダミーデータを入れました（生徒 101〜110: みょうじ せいと / 講師 01〜03: みょうじ こうし）");
await db.$disconnect();
