/**
 * リアルタイムの接続（WebSocket、/api/ws）。切れたら自動でつなぎ直し、入っていた場所に入り直す。
 * つなぎ直すとサーバー上の自分の id が変わるので、画面は "joined" を受けたら通話を作り直す
 */
import type { ChannelKey, ClientMsg, MediaState, ServerMsg } from "../../shared/realtime-types";

export type SocketStatus = "connecting" | "open" | "reconnecting" | "closed";

export class RealtimeSocket {
  private ws: WebSocket | null = null;
  private listeners = new Set<(m: ServerMsg) => void>();
  private statusListeners = new Set<(s: SocketStatus) => void>();
  private channel: { key: ChannelKey; media?: MediaState } | null = null;
  private retry = 0;
  private retryTimer: number | null = null;
  private pingTimer: number | null = null;
  private stopped = false;
  status: SocketStatus = "connecting";

  constructor(private url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/ws`) {
    this.open();
  }

  private setStatus(s: SocketStatus) {
    this.status = s;
    for (const l of this.statusListeners) l(s);
  }

  private open() {
    if (this.stopped) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setStatus("open");
      if (this.channel) this.send({ t: "join", channel: this.channel.key, media: this.channel.media });
      this.pingTimer = window.setInterval(() => this.send({ t: "ping" }), 25_000);
    };
    ws.onmessage = (e) => {
      let m: ServerMsg;
      try {
        m = JSON.parse(String(e.data)) as ServerMsg;
      } catch {
        return;
      }
      // 出された（別の画面で入った・閉まった）、入れなかったときは、入り直さない
      if (m.t === "closed" || (m.t === "error" && (m.code === "FORBIDDEN" || m.code === "NOT_OPEN" || m.code === "UNAUTHORIZED"))) this.channel = null;
      for (const l of this.listeners) l(m);
    };
    ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.ws = null;
      if (this.stopped) {
        this.setStatus("closed");
        return;
      }
      this.setStatus("reconnecting");
      const wait = Math.min(10_000, 1000 * 2 ** this.retry++);
      this.retryTimer = window.setTimeout(() => this.open(), wait);
    };
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  join(key: ChannelKey, media?: MediaState) {
    this.channel = { key, media };
    this.send({ t: "join", channel: key, media });
  }

  /** つなぎ直したときに送る自分の状態（マイク・カメラ）を新しくしておく */
  updateMedia(media: MediaState) {
    if (this.channel) this.channel.media = media;
  }

  leave() {
    this.channel = null;
    this.send({ t: "leave" });
  }

  onMessage(l: (m: ServerMsg) => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  onStatus(l: (s: SocketStatus) => void) {
    this.statusListeners.add(l);
    return () => this.statusListeners.delete(l);
  }

  close() {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.close();
    this.setStatus("closed");
  }
}
