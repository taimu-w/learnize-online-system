import "dotenv/config";
import { execSync } from "node:child_process";

/** テスト用DBにマイグレーションを当てる（データの片付けは各テストの resetData で行う） */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL を .env に設定してください");
  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "inherit",
  });
}
