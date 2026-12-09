/**
 * Daily（特別授業の通話）の API。ルームと参加用トークンを作る。未設定なら「準備中」、テストは fakeDaily
 */
import { AppError } from "../errors.js";

/**
 * Daily（特別授業のビデオ通話。仕様書「通信の構成と費用」: 月10,000分まで無料）。
 * DAILY_API_KEY があればルームと入室用のトークンを作る。無ければ特別授業のルームは「準備中」と出す。
 * キーはサーバーだけが持ち、画面には期限の短いトークンだけを渡す
 */

export interface DailyRoomOptions {
  /** ルームが使えなくなる時刻（これを過ぎると全員出される） */
  expiresAt: Date;
  maxParticipants: number;
}

export interface DailyTokenOptions {
  roomName: string;
  userId: string;
  userName: string;
  /** 講師（画面共有ができ、ほかの人のマイクを止められる） */
  owner: boolean;
  /** 画面共有ができるか（仕様: 講師だけ） */
  screenshare: boolean;
  /** カメラを切って入る（管理者） */
  videoOff: boolean;
  expiresAt: Date;
}

export interface DailyProvider {
  configured: boolean;
  /** ルームを用意する（無ければ作る）。ルームの URL を返す */
  ensureRoom(name: string, opts: DailyRoomOptions): Promise<string>;
  /** 入室用のトークン */
  token(opts: DailyTokenOptions): Promise<string>;
}

/**
 * Daily の API が使えなかったとき（502）。message は原因（ログに残す）で、画面にはいつも同じ案内を返す
 */
export class DailyError extends AppError {
  constructor(message: string) {
    super(message, 502, "DAILY");
  }

  override body() {
    return { error: this.code, message: "ビデオ通話（Daily）の準備に失敗しました。少し待ってからもう一度入ってください" };
  }
}

export const dailyNotConfigured: DailyProvider = {
  configured: false,
  ensureRoom: async () => {
    throw new DailyError("Daily が設定されていません");
  },
  token: async () => {
    throw new DailyError("Daily が設定されていません");
  },
};

type FetchFn = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

const API = "https://api.daily.co/v1";
const sec = (d: Date) => Math.floor(d.getTime() / 1000);

export function dailyApi(apiKey: string, fetchFn: FetchFn = fetch as unknown as FetchFn): DailyProvider {
  const headers = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  const urls = new Map<string, string>();
  const fail = async (what: string, r: { status: number; text(): Promise<string> }) => {
    const body = (await r.text().catch(() => "")).slice(0, 200);
    return new DailyError(`Daily の${what}に失敗しました（${r.status}）${body ? `: ${body}` : ""}`);
  };
  return {
    configured: true,
    async ensureRoom(name, opts) {
      const cached = urls.get(name);
      if (cached) return cached;
      const got = await fetchFn(`${API}/rooms/${encodeURIComponent(name)}`, { headers });
      if (got.ok) {
        const url = ((await got.json()) as { url: string }).url;
        urls.set(name, url);
        return url;
      }
      if (got.status !== 404) throw await fail("ルームの確認", got);
      const created = await fetchFn(`${API}/rooms`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          name,
          privacy: "private",
          properties: {
            exp: sec(opts.expiresAt),
            eject_at_room_exp: true,
            max_participants: opts.maxParticipants,
            enable_chat: true,
            enable_screenshare: true,
            enable_knocking: false,
            enable_prejoin_ui: true,
            lang: "jp",
          },
        }),
      });
      if (!created.ok) throw await fail("ルームの作成", created);
      const url = ((await created.json()) as { url: string }).url;
      urls.set(name, url);
      return url;
    },
    async token(o) {
      const r = await fetchFn(`${API}/meeting-tokens`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          properties: {
            room_name: o.roomName,
            user_id: o.userId,
            user_name: o.userName,
            is_owner: o.owner,
            enable_screenshare: o.screenshare,
            start_video_off: o.videoOff,
            exp: sec(o.expiresAt),
            eject_at_token_exp: true,
            lang: "jp",
          },
        }),
      });
      if (!r.ok) throw await fail("トークンの作成", r);
      return ((await r.json()) as { token: string }).token;
    },
  };
}

/** テスト用: 呼ばれた内容をためる */
export function fakeDaily() {
  const rooms = new Map<string, DailyRoomOptions>();
  const tokens: DailyTokenOptions[] = [];
  const provider: DailyProvider = {
    configured: true,
    async ensureRoom(name, opts) {
      if (!rooms.has(name)) rooms.set(name, opts);
      return `https://example.daily.co/${name}`;
    },
    async token(o) {
      tokens.push(o);
      return `token-${o.userId}`;
    },
  };
  return { provider, rooms, tokens };
}
