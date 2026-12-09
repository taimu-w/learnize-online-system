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
  const code = String(200 + i); // 生徒は3桁（201〜210）
  const day = String(i).padStart(2, "0");
  await db.user.upsert({
    where: { loginCode: code },
    update: { birthDate: new Date(`2010-04-${day}T00:00:00Z`) },
    create: {
      role: "STUDENT",
      birthDate: new Date(`2010-04-${day}T00:00:00Z`),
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
  const code = String(10 + i); // 講師は2桁（11〜13）
  await db.user.upsert({
    where: { loginCode: code },
    update: { birthDate: new Date(`1990-01-0${i}T00:00:00Z`), isAdmin: i <= 2 },
    create: {
      role: "TEACHER",
      isAdmin: i <= 2, // 11・12 は管理者
      birthDate: new Date(`1990-01-0${i}T00:00:00Z`),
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
// 講師11を塾長（管理者のトップ）にする
const head = await db.user.findUniqueOrThrow({ where: { loginCode: "11" } });
await db.appSettings.update({ where: { id: 1 }, data: { headAdminId: head.id } });
console.log("ダミーデータを入れました（生徒 201〜210: 生年月日 2010-04-01〜2010-04-10 / 講師 11〜13: 生年月日 1990-01-01〜1990-01-03。11・12 は管理者、11 は塾長）");
await db.$disconnect();
