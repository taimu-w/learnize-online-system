/**
 * LINE Messaging API の送信（push）と、設定の診断。未設定なら何もしない LineClient
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * LINE 公式アカウント（Messaging API）とのやりとり。
 * - push: 通知を送る（無料のコミュニケーションプランは月200通まで。超えると 429 になる）
 * - reply: 連携コードを受け取ったときの返事（返事は通数に数えない）
 * 値（チャネルシークレット・チャネルアクセストークン）は環境変数。手順は docs/line-setup.md
 */
export interface LineClient {
  configured: boolean;
  push(to: string, text: string, retryKey: string): Promise<void>;
  reply(replyToken: string, text: string): Promise<void>;
  /** Webhook の署名（X-Line-Signature）が正しいか */
  verifySignature(rawBody: Buffer, signature: string | undefined): boolean;
  /** 設定の確認（値そのものは返さない）。トークンで公式アカウントの情報が取れるか、シークレットの形が正しいか */
  diagnose(): Promise<LineDiagnosis>;
}

export interface LineDiagnosis {
  configured: boolean;
  /** チャネルシークレットが32文字の英数字（0-9a-f）か */
  secretFormatOk: boolean;
  /** アクセストークンで公式アカウントの情報が取れたか */
  tokenOk: boolean;
  /** 取れた公式アカウントの表示名と ID（@xxxx） */
  botName?: string;
  basicId?: string;
  error?: string;
}

/** チャネルシークレットの形（32文字の 0-9a-f） */
export const SECRET_FORMAT = /^[0-9a-f]{32}$/;

export class LineApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
  /** 時間をおいて送り直せば届く見込みがある（LINE 側の一時的な不調）。それ以外はメールに切り替える */
  get retryable() {
    return this.status >= 500 || this.status === 0;
  }
}

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

const PUSH_URL = "https://api.line.me/v2/bot/message/push";
const REPLY_URL = "https://api.line.me/v2/bot/message/reply";
const INFO_URL = "https://api.line.me/v2/bot/info";
/** LINE のテキストメッセージの上限 */
const MAX_TEXT = 5000;

export function lineApiClient(cfg: { channelSecret: string; accessToken: string }, fetchFn: FetchFn = fetch as unknown as FetchFn): LineClient {
  async function post(url: string, body: object, extra: Record<string, string> = {}) {
    let res;
    try {
      res = await fetchFn(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.accessToken}`, "Content-Type": "application/json", ...extra },
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new LineApiError(0, `LINE に接続できませんでした: ${(e as Error).message}`);
    }
    // 409 は同じ retryKey で送信済み（前回の送信が届いていた）
    if (!res.ok && res.status !== 409) throw new LineApiError(res.status, `LINE での送信に失敗しました（${res.status}）: ${summary(await res.text())}`);
  }
  return {
    configured: true,
    push: (to, text, retryKey) => post(PUSH_URL, { to, messages: [{ type: "text", text: text.slice(0, MAX_TEXT) }] }, { "X-Line-Retry-Key": retryKey }),
    reply: (replyToken, text) => post(REPLY_URL, { replyToken, messages: [{ type: "text", text: text.slice(0, MAX_TEXT) }] }),
    async diagnose() {
      const base = { configured: true, secretFormatOk: SECRET_FORMAT.test(cfg.channelSecret) };
      try {
        const res = await fetchFn(INFO_URL, { method: "GET", headers: { Authorization: `Bearer ${cfg.accessToken}` } });
        const text = await res.text();
        if (!res.ok) return { ...base, tokenOk: false, error: `アクセストークンが使えません（${res.status}）: ${summary(text)}` };
        const j = JSON.parse(text) as { displayName?: string; basicId?: string };
        return { ...base, tokenOk: true, botName: j.displayName, basicId: j.basicId };
      } catch (e) {
        return { ...base, tokenOk: false, error: `LINE に接続できませんでした: ${(e as Error).message}` };
      }
    },
    verifySignature(rawBody, signature) {
      if (!signature) return false;
      const expected = createHmac("sha256", cfg.channelSecret).update(rawBody).digest();
      const given = Buffer.from(signature, "base64");
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
}

function summary(body: string): string {
  try {
    const j = JSON.parse(body) as { message?: string };
    if (j.message) return j.message;
  } catch {
    // JSON でない
  }
  return body.slice(0, 200);
}

/** LINE が未設定のとき。連携も送信もしない（通知はメールで送る） */
export const notConfiguredLine: LineClient = {
  configured: false,
  async push() {
    throw new LineApiError(0, "LINE が設定されていません");
  },
  async reply() {},
  verifySignature: () => false,
  diagnose: async () => ({ configured: false, secretFormatOk: false, tokenOk: false }),
};

/** 貼り付けで混ざりやすい前後の空白・改行・引用符を取り除く */
export const cleanSecret = (v: string | undefined) => v?.trim().replace(/^["'](.*)["']$/s, "$1").trim() || undefined;

export function lineFromEnv(env: { LINE_CHANNEL_SECRET?: string; LINE_CHANNEL_ACCESS_TOKEN?: string }): LineClient {
  const channelSecret = cleanSecret(env.LINE_CHANNEL_SECRET);
  const accessToken = cleanSecret(env.LINE_CHANNEL_ACCESS_TOKEN);
  if (channelSecret && accessToken) return lineApiClient({ channelSecret, accessToken });
  return notConfiguredLine;
}

/** 通知の記録の id から、送り直しても同じになる retryKey（UUID の形）を作る */
export function retryKeyOf(id: string): string {
  const h = createHash("sha256").update(id).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** テスト用: 送ったものをためる。fail に入れた宛先は status で失敗させる */
export function memoryLine(secret = "test-secret") {
  const pushed: { to: string; text: string; retryKey: string }[] = [];
  const replied: { replyToken: string; text: string }[] = [];
  const fail = new Map<string, number>();
  return {
    configured: true,
    pushed,
    replied,
    fail,
    secret,
    async push(to: string, text: string, retryKey: string) {
      const status = fail.get(to);
      if (status !== undefined) throw new LineApiError(status, `LINE での送信に失敗しました（${status}）（テスト）`);
      pushed.push({ to, text, retryKey });
    },
    async reply(replyToken: string, text: string) {
      replied.push({ replyToken, text });
    },
    verifySignature(rawBody: Buffer, signature: string | undefined) {
      return signature === createHmac("sha256", secret).update(rawBody).digest("base64");
    },
    async diagnose(): Promise<LineDiagnosis> {
      return { configured: true, secretFormatOk: true, tokenOk: true, botName: "テスト塾", basicId: "@test" };
    },
  };
}
