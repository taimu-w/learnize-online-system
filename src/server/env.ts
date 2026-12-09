/**
 * 環境変数の読み込みと確認。秘密の値はここで読むだけで、コードには書かない（.env はコミットしない）
 */
import { z } from "zod";

/** 任意の文字列。空文字は「未設定」として undefined にする（.env に `KEY=` と書いた場合） */
const blankToUndefined = z.literal("").transform(() => undefined);
const optionalString = () => z.string().optional().or(blankToUndefined);

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().min(1),
  /** 管理アカウントのログインコード（4桁） */
  ADMIN_LOGIN_CODE: z.string().regex(/^[0-9]{4}$/, "ADMIN_LOGIN_CODE は4桁の数字"),
  /** 管理アカウントの初期パスワード。DBに管理アカウントがいないときだけ使う */
  ADMIN_INITIAL_PASSWORD: z.string().min(1),
  /** メールの送信元（塾用の Gmail アドレス）。未設定ならメールは送らず記録だけ残す */
  GMAIL_USER: z.string().email().optional().or(blankToUndefined),
  /**
   * Gmail API で送るための値（Google Cloud の OAuth クライアントと更新用トークン）。Render の無料プランはこちら。
   * 手順は docs/deploy.md。コードやチャットには書かない
   */
  GMAIL_CLIENT_ID: optionalString(),
  GMAIL_CLIENT_SECRET: optionalString(),
  GMAIL_REFRESH_TOKEN: optionalString(),
  /** Gmail のアプリパスワード（16文字、SMTP）。Render の無料プランでは使えない。有料にしたときの予備 */
  GMAIL_APP_PASSWORD: optionalString(),
  /** メールの差出人の表示名 */
  MAIL_FROM_NAME: z.string().default("オンライン学習塾"),
  /**
   * LINE 公式アカウント（Messaging API）のチャネルシークレットとチャネルアクセストークン（長期）。
   * 未設定なら LINE の連携・通知はせず、すべてメールで送る。手順は docs/line-setup.md
   */
  LINE_CHANNEL_SECRET: optionalString(),
  LINE_CHANNEL_ACCESS_TOKEN: optionalString(),
  /**
   * 添付（画像・PDF）の置き場所: Cloudflare R2。未設定なら添付は使えない（画面に欄を出さない）。
   * 手順は docs/r2-setup.md。キーはコードやチャットに書かない
   */
  R2_ACCOUNT_ID: optionalString(),
  R2_ACCESS_KEY_ID: optionalString(),
  R2_SECRET_ACCESS_KEY: optionalString(),
  R2_BUCKET: optionalString(),
  /**
   * Cloudflare TURN（ルーム・自習室の通話が P2P でつながらないときの中継。月1,000GBまで無料）。
   * TURN キーの ID と API トークン。未設定なら STUN だけでつなぐ。手順は docs/rooms-setup.md
   */
  CLOUDFLARE_TURN_KEY_ID: optionalString(),
  CLOUDFLARE_TURN_API_TOKEN: optionalString(),
  /** 特別授業の通話（Daily）。無ければ特別授業のルームは「準備中」 */
  DAILY_API_KEY: optionalString(),
  /** メールに載せるアプリのURL（例: https://xxxx.onrender.com） */
  APP_URL: z.string().url().optional().or(blankToUndefined),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`);
    throw new Error(`環境変数が正しくありません:\n${lines.join("\n")}`);
  }
  return parsed.data;
}
