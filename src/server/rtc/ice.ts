/**
 * WebRTC の ICE サーバー。
 * - STUN（無料の公開サーバー）で、まず P2P でつなぐ
 * - つながらないとき（会社・学校の回線、モバイル回線の一部）は TURN で中継する。
 *   仕様は Cloudflare TURN（月1,000GBまで無料）。CLOUDFLARE_TURN_KEY_ID と CLOUDFLARE_TURN_API_TOKEN があれば、
 *   短い期限の資格情報をその都度作って渡す（キーそのものは画面に出さない）。無ければ STUN だけ
 */
import type { IceServersView } from "../../shared/room-types.js";

export interface IceProvider {
  turnConfigured: boolean;
  get(): Promise<IceServersView>;
}

const STUN: IceServersView["iceServers"] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

export const stunOnly: IceProvider = { turnConfigured: false, get: async () => ({ iceServers: STUN, turn: false }) };

type Fetch = typeof fetch;

export function cloudflareTurn(keyId: string, apiToken: string, opts: { ttlSec?: number; fetchImpl?: Fetch; log?: (msg: string, err?: unknown) => void } = {}): IceProvider {
  const ttl = opts.ttlSec ?? 6 * 60 * 60;
  const f = opts.fetchImpl ?? fetch;
  // 同じ資格情報をしばらく使い回す（呼び出しの回数を減らす）
  let cache: { at: number; servers: IceServersView["iceServers"] } | null = null;
  return {
    turnConfigured: true,
    async get() {
      if (cache && Date.now() - cache.at < (ttl / 2) * 1000) return { iceServers: [...STUN, ...cache.servers], turn: true };
      try {
        const res = await f(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ttl }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = (await res.json()) as { iceServers?: unknown };
        const list = (Array.isArray(j.iceServers) ? j.iceServers : j.iceServers ? [j.iceServers] : []) as IceServersView["iceServers"];
        // STUN は自前で入れているので、TURN（username のあるもの）だけを使う
        const servers = list.filter((s) => s && s.username && s.credential);
        if (servers.length === 0) throw new Error("TURN の資格情報が返りませんでした");
        cache = { at: Date.now(), servers };
        return { iceServers: [...STUN, ...servers], turn: true };
      } catch (e) {
        opts.log?.("Cloudflare TURN の資格情報を作れませんでした（STUN だけでつなぎます）", e);
        return { iceServers: STUN, turn: false };
      }
    },
  };
}
