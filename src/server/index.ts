/**
 * サーバーの起動（node dist/server/index.js）。環境変数から DB・メール・LINE・添付・通話などを作り、
 * app.ts で組み立てて listen する。定時の処理（jobs/runner.ts）もここで始める
 */
import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./env.js";
import { dailyApi, dailyNotConfigured } from "./rtc/daily.js";
import { createDb } from "./db.js";
import { buildApp } from "./app.js";
import { ensureAdmin } from "./auth/admin-bootstrap.js";
import { ensureDefaults } from "./bootstrap.js";
import { offsetClock, systemClock } from "./clock.js";
import { startJobScheduler } from "./jobs/runner.js";
import { mailerFromEnv } from "./notify/mailer.js";
import { emailNotifier } from "./notify/email-notifier.js";
import { lineFromEnv } from "./line/client.js";
import { storeFromEnv } from "./attachments/store.js";
import { cloudflareTurn, stunOnly } from "./rtc/ice.js";
import { closeDanglingVisits } from "./rooms/service.js";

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
// Gmail API（無料プランでも送れる）を優先し、なければアプリパスワード（SMTP）
const { mailer, method: mailMethod } = mailerFromEnv(env);
if (mailMethod === "none") {
  console.warn("メールの送信は設定されていません（GMAIL_USER と GMAIL_CLIENT_ID・GMAIL_CLIENT_SECRET・GMAIL_REFRESH_TOKEN）。通知は記録だけ残します");
} else {
  console.log(`メールは ${mailMethod === "gmail-api" ? "Gmail API" : "Gmail の SMTP"} で送ります`);
}
// LINE: チャネルシークレットとアクセストークンがあれば、連携した人に一部の通知を LINE で送る
const line = lineFromEnv(env);
console.log(line.configured ? "LINE の連携と通知を使います" : "LINE は設定されていません（LINE_CHANNEL_SECRET・LINE_CHANNEL_ACCESS_TOKEN）。通知はメールだけで送ります");
// 添付: Cloudflare R2 が設定されていれば、質問・回答に画像・PDFを付けられる
const store = storeFromEnv(env);
console.log(store.configured ? "添付は Cloudflare R2 に置きます" : "添付の保存先は設定されていません（R2_ACCOUNT_ID・R2_ACCESS_KEY_ID・R2_SECRET_ACCESS_KEY・R2_BUCKET）。添付は使えません");
// ルーム・自習室の通話: STUN で P2P。Cloudflare TURN のキーがあれば、つながらないときに中継する
const ice =
  env.CLOUDFLARE_TURN_KEY_ID && env.CLOUDFLARE_TURN_API_TOKEN
    ? cloudflareTurn(env.CLOUDFLARE_TURN_KEY_ID, env.CLOUDFLARE_TURN_API_TOKEN, { log: (m, e) => console.error(m, e) })
    : stunOnly;
console.log(ice.turnConfigured ? "通話の中継に Cloudflare TURN を使います" : "Cloudflare TURN は設定されていません（CLOUDFLARE_TURN_KEY_ID・CLOUDFLARE_TURN_API_TOKEN）。通話は STUN だけでつなぎます");
// 特別授業の通話: Daily の API キーがあればルームを作る。無ければ特別授業のルームは「準備中」
const daily = env.DAILY_API_KEY ? dailyApi(env.DAILY_API_KEY) : dailyNotConfigured;
console.log(daily.configured ? "特別授業の通話に Daily を使います" : "Daily は設定されていません（DAILY_API_KEY）。特別授業のルームは準備中と出ます");
// 前の起動で閉じていないルームの入室の記録を閉じる（接続はもう切れている）
const dangling = await closeDanglingVisits(db, clock());
if (dangling > 0) console.log(`ルームの入室の記録 ${dangling} 件を閉じました（再起動のため）`);
let kick = () => {};
const notifier = emailNotifier(db, { appUrl: env.APP_URL, clock, afterEnqueue: () => kick() });

const app = await buildApp({
  db,
  clock,
  notifier,
  mailer,
  line,
  store,
  ice,
  daily,
  secureCookie: env.NODE_ENV === "production",
  webRoot,
  logger: true,
});
await app.listen({ port: env.PORT, host: "0.0.0.0" });
// ルームの片付け・自習室を閉める見回り
app.hub.start();

// 定時の処理（学年の更新、催促・リマインドのメール、メールの送信）を1分ごとに確かめる
const scheduler = startJobScheduler(db, clock, mailer, line, {
  appUrl: env.APP_URL,
  store,
  log: (msg, err) => (err ? app.log.error({ err }, msg) : app.log.info(msg)),
});
kick = scheduler.kick;
