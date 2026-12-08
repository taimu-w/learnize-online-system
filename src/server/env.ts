import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().min(1),
  /** 塾長のログインコード（4桁） */
  ADMIN_LOGIN_CODE: z.string().regex(/^[0-9]{4}$/, "ADMIN_LOGIN_CODE は4桁の数字"),
  /** 塾長の初期パスワード。DBに塾長がいないときだけ使う */
  ADMIN_INITIAL_PASSWORD: z.string().min(1),
  /** メールの送信元（塾用の Gmail アドレス）。未設定ならメールは送らず記録だけ残す */
  GMAIL_USER: z.string().email().optional().or(z.literal("").transform(() => undefined)),
  /**
   * Gmail API で送るための値（Google Cloud の OAuth クライアントと更新用トークン）。Render の無料プランはこちら。
   * 手順は docs/deploy.md。コードやチャットには書かない
   */
  GMAIL_CLIENT_ID: z.string().optional().or(z.literal("").transform(() => undefined)),
  GMAIL_CLIENT_SECRET: z.string().optional().or(z.literal("").transform(() => undefined)),
  GMAIL_REFRESH_TOKEN: z.string().optional().or(z.literal("").transform(() => undefined)),
  /** Gmail のアプリパスワード（16文字、SMTP）。Render の無料プランでは使えない。有料にしたときの予備 */
  GMAIL_APP_PASSWORD: z.string().optional().or(z.literal("").transform(() => undefined)),
  /** メールの差出人の表示名 */
  MAIL_FROM_NAME: z.string().default("オンライン学習塾"),
  /**
   * LINE 公式アカウント（Messaging API）のチャネルシークレットとチャネルアクセストークン（長期）。
   * 未設定なら LINE の連携・通知はせず、すべてメールで送る。手順は docs/line-setup.md
   */
  LINE_CHANNEL_SECRET: z.string().optional().or(z.literal("").transform(() => undefined)),
  LINE_CHANNEL_ACCESS_TOKEN: z.string().optional().or(z.literal("").transform(() => undefined)),
  /**
   * 添付（画像・PDF）の置き場所: Cloudflare R2。未設定なら添付は使えない（画面に欄を出さない）。
   * 手順は docs/r2-setup.md。キーはコードやチャットに書かない
   */
  R2_ACCOUNT_ID: z.string().optional().or(z.literal("").transform(() => undefined)),
  R2_ACCESS_KEY_ID: z.string().optional().or(z.literal("").transform(() => undefined)),
  R2_SECRET_ACCESS_KEY: z.string().optional().or(z.literal("").transform(() => undefined)),
  R2_BUCKET: z.string().optional().or(z.literal("").transform(() => undefined)),
  /**
   * Cloudflare TURN（ルーム・自習室の通話が P2P でつながらないときの中継。月1,000GBまで無料）。
   * TURN キーの ID と API トークン。未設定なら STUN だけでつなぐ。手順は docs/rooms-setup.md
   */
  CLOUDFLARE_TURN_KEY_ID: z.string().optional().or(z.literal("").transform(() => undefined)),
  CLOUDFLARE_TURN_API_TOKEN: z.string().optional().or(z.literal("").transform(() => undefined)),
  /** 特別授業の通話（Daily）。無ければ特別授業のルームは「準備中」 */
  DAILY_API_KEY: z.string().optional().or(z.literal("").transform(() => undefined)),
  /** メールに載せるアプリのURL（例: https://xxxx.onrender.com） */
  APP_URL: z.string().url().optional().or(z.literal("").transform(() => undefined)),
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
