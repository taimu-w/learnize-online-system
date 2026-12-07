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
}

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

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

const PUSH_URL = "https://api.line.me/v2/bot/message/push";
const REPLY_URL = "https://api.line.me/v2/bot/message/reply";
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
};

export function lineFromEnv(env: { LINE_CHANNEL_SECRET?: string; LINE_CHANNEL_ACCESS_TOKEN?: string }): LineClient {
  if (env.LINE_CHANNEL_SECRET && env.LINE_CHANNEL_ACCESS_TOKEN)
    return lineApiClient({ channelSecret: env.LINE_CHANNEL_SECRET, accessToken: env.LINE_CHANNEL_ACCESS_TOKEN });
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
  };
}
