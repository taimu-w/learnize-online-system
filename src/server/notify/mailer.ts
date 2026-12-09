/**
 * メールの送信。Gmail API（Render の無料プランで使える）か SMTP。未設定なら送らない Mailer
 */
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer/index.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/** メールを送る窓口。configured=false なら送らない（記録だけ残す） */
export interface Mailer {
  configured: boolean;
  send(msg: MailMessage): Promise<void>;
}

/**
 * 塾用の Gmail から送る（SMTP、アプリパスワード）。
 * Render の無料プランは SMTP の通信を止めているので使えない。有料プランにしたときの予備
 */
export function gmailMailer(user: string, appPassword: string, fromName: string): Mailer {
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass: appPassword.replace(/\s/g, "") },
  });
  return {
    configured: true,
    async send(msg) {
      await transport.sendMail({ from: { name: fromName, address: user }, to: msg.to, subject: msg.subject, text: msg.text });
    },
  };
}

export interface GmailApiConfig {
  user: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  fromName: string;
}

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

/**
 * 塾用の Gmail から Gmail API（HTTPS）で送る。Render の無料プランでも送れる。
 * OAuth の更新用トークン（refresh token）から、その都度アクセストークンを取り直す（約1時間使い回す）
 */
export function gmailApiMailer(config: GmailApiConfig, fetchFn: FetchFn = fetch as unknown as FetchFn): Mailer {
  let token: { value: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && Date.now() < token.expiresAt) return token.value;
    const res = await fetchFn(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`Gmail の認証に失敗しました（${res.status}）: ${errorSummary(body)}`);
    const json = JSON.parse(body) as { access_token: string; expires_in?: number };
    // 期限の1分前には取り直す
    token = { value: json.access_token, expiresAt: Date.now() + ((json.expires_in ?? 3600) - 60) * 1000 };
    return token.value;
  }

  return {
    configured: true,
    async send(msg) {
      const raw = await buildRawMessage(config, msg);
      const res = await fetchFn(SEND_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ raw }),
      });
      if (res.status === 401) token = null; // 次の送信で取り直す
      if (!res.ok) throw new Error(`Gmail での送信に失敗しました（${res.status}）: ${errorSummary(await res.text())}`);
    },
  };
}

/** メール本体（日本語の件名・差出人名も正しく符号化）を作り、Gmail API 用の base64url にする */
export async function buildRawMessage(config: Pick<GmailApiConfig, "user" | "fromName">, msg: MailMessage): Promise<string> {
  const mail = new MailComposer({
    from: { name: config.fromName, address: config.user },
    to: msg.to,
    subject: msg.subject,
    text: msg.text,
    textEncoding: "base64",
  });
  const buf = await mail.compile().build();
  return buf.toString("base64url");
}

/** Google のエラー応答から短い説明を取り出す（トークンなどの値は含まれない） */
function errorSummary(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: string | { message?: string }; error_description?: string };
    if (typeof j.error === "string") return [j.error, j.error_description].filter(Boolean).join(" ");
    if (j.error?.message) return j.error.message;
  } catch {
    // JSON でない
  }
  return body.slice(0, 200);
}

export interface MailEnv {
  GMAIL_USER?: string;
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN?: string;
  GMAIL_APP_PASSWORD?: string;
  MAIL_FROM_NAME: string;
}

/**
 * 環境変数から送り方を選ぶ。Gmail API の値がそろっていれば Gmail API、
 * なければアプリパスワード（SMTP）、どちらもなければ送らない
 */
export function mailerFromEnv(env: MailEnv): { mailer: Mailer; method: "gmail-api" | "smtp" | "none" } {
  const user = env.GMAIL_USER;
  if (user && env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN) {
    return {
      method: "gmail-api",
      mailer: gmailApiMailer({
        user,
        clientId: env.GMAIL_CLIENT_ID,
        clientSecret: env.GMAIL_CLIENT_SECRET,
        refreshToken: env.GMAIL_REFRESH_TOKEN,
        fromName: env.MAIL_FROM_NAME,
      }),
    };
  }
  if (user && env.GMAIL_APP_PASSWORD) {
    return { method: "smtp", mailer: gmailMailer(user, env.GMAIL_APP_PASSWORD, env.MAIL_FROM_NAME) };
  }
  return { method: "none", mailer: notConfiguredMailer };
}

/** Gmail が未設定のとき。送らない */
export const notConfiguredMailer: Mailer = {
  configured: false,
  async send() {
    throw new Error("メールの送信が設定されていません");
  },
};

/** テスト用: 送ったメールをためる。fail に入れた宛先は失敗させる */
export function memoryMailer() {
  const sent: MailMessage[] = [];
  const fail = new Set<string>();
  return {
    configured: true,
    sent,
    fail,
    async send(msg: MailMessage) {
      if (fail.has(msg.to)) throw new Error("送信に失敗しました（テスト）");
      sent.push(msg);
    },
  };
}
