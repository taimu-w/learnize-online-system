import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./env.js";
import { createDb } from "./db.js";
import { buildApp } from "./app.js";
import { ensureAdmin } from "./auth/admin-bootstrap.js";
import { ensureDefaults } from "./bootstrap.js";
import { offsetClock, systemClock } from "./clock.js";
import { startJobScheduler } from "./jobs/runner.js";
import { gmailMailer, notConfiguredMailer } from "./notify/mailer.js";
import { emailNotifier } from "./notify/email-notifier.js";

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
await ensureAdmin(db, env);
await ensureDefaults(db);

// dist/server/server/index.js から見た dist/web
const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "../../web");

// 開発用: DEV_FAKE_NOW="2026-12-12T16:30:00+09:00" のように指定すると、その日時から時計が進む
const fakeNow = env.NODE_ENV !== "production" ? process.env.DEV_FAKE_NOW : undefined;
if (fakeNow) console.warn(`[開発用] 時計を ${fakeNow} に合わせています`);

const clock = fakeNow ? offsetClock(new Date(fakeNow)) : systemClock;

// メール: 塾用の Gmail が設定されていれば送る。なければ記録だけ（管理画面の「通知の記録」）
const mailer =
  env.GMAIL_USER && env.GMAIL_APP_PASSWORD ? gmailMailer(env.GMAIL_USER, env.GMAIL_APP_PASSWORD, env.MAIL_FROM_NAME) : notConfiguredMailer;
if (!mailer.configured) console.warn("メールの送信は設定されていません（GMAIL_USER・GMAIL_APP_PASSWORD）。通知は記録だけ残します");
let kick = () => {};
const notifier = emailNotifier(db, { appUrl: env.APP_URL, clock, afterEnqueue: () => kick() });

const app = await buildApp({
  db,
  clock,
  notifier,
  mailConfigured: mailer.configured,
  secureCookie: env.NODE_ENV === "production",
  webRoot,
  logger: true,
});
await app.listen({ port: env.PORT, host: "0.0.0.0" });

// 定時の処理（学年の更新、催促・リマインドのメール、メールの送信）を1分ごとに確かめる
const scheduler = startJobScheduler(db, clock, mailer, {
  appUrl: env.APP_URL,
  log: (msg, err) => (err ? app.log.error({ err }, msg) : app.log.info(msg)),
});
kick = scheduler.kick;
