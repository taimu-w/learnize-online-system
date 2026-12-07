/**
 * WebRTC の P2P（全員と1対1でつなぐ）。リフレクションのルーム（2〜3人）と自習室の会話（3人まで）で使う。
 * つなぐ手順は「Perfect negotiation」（両方から同時に申し込んでもぶつからない）。
 * つながらないときは ICE サーバー（STUN、設定があれば Cloudflare TURN）で中継する
 */
import type { SignalData } from "../../shared/realtime-types";

export interface RemoteMedia {
  peerId: string;
  /** 受け取った MediaStream（カメラ・マイク、画面共有は別の stream） */
  streams: Map<string, MediaStream>;
  state: RTCPeerConnectionState;
}

interface Conn {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  /** 自分が送っている track と sender */
  senders: Map<string, RTCRtpSender>;
  streams: Map<string, MediaStream>;
  /** remoteDescription を当てる前に届いた候補 */
  pending: RTCIceCandidateInit[];
}

export class PeerMesh {
  private conns = new Map<string, Conn>();
  private local: { track: MediaStreamTrack; stream: MediaStream }[] = [];

  constructor(
    private selfId: string,
    private iceServers: RTCIceServer[],
    private sendSignal: (to: string, data: SignalData) => void,
    private onChange: (peers: RemoteMedia[]) => void,
  ) {}

  peerIds() {
    return [...this.conns.keys()];
  }

  private emit() {
    this.onChange([...this.conns.entries()].map(([peerId, c]) => ({ peerId, streams: new Map(c.streams), state: c.pc.connectionState })));
  }

  private create(peerId: string): Conn {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const conn: Conn = { pc, polite: this.selfId > peerId, makingOffer: false, ignoreOffer: false, senders: new Map(), streams: new Map(), pending: [] };
    this.conns.set(peerId, conn);
    pc.onnegotiationneeded = async () => {
      try {
        conn.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) this.sendSignal(peerId, { kind: "description", description: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
      } catch (e) {
        console.warn("申し込みに失敗しました", e);
      } finally {
        conn.makingOffer = false;
      }
    };
    pc.onicecandidate = ({ candidate }) => {
      const c = candidate?.toJSON();
      this.sendSignal(peerId, { kind: "candidate", candidate: c ? { candidate: c.candidate ?? "", sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex, usernameFragment: c.usernameFragment } : null });
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      conn.streams.set(stream.id, stream);
      const drop = () => {
        if (stream.getTracks().every((t) => t.readyState === "ended") || stream.getTracks().length === 0) conn.streams.delete(stream.id);
        this.emit();
      };
      stream.onremovetrack = drop;
      e.track.onended = drop;
      e.track.onmute = () => this.emit();
      e.track.onunmute = () => this.emit();
      this.emit();
    };
    pc.onconnectionstatechange = () => {
      // つながらなくなったら ICE をやり直す（回線が変わったときなど）
      if (pc.connectionState === "failed") pc.restartIce();
      this.emit();
    };
    for (const l of this.local) conn.senders.set(l.track.id, pc.addTrack(l.track, l.stream));
    this.emit();
    return conn;
  }

  /** 相手とつなぐ（すでにつないでいれば何もしない） */
  connect(peerId: string) {
    if (peerId === this.selfId || this.conns.has(peerId)) return;
    this.create(peerId);
  }

  async handleSignal(from: string, data: SignalData) {
    const conn = this.conns.get(from) ?? this.create(from);
    const { pc } = conn;
    try {
      if (data.kind === "description") {
        const d = data.description as RTCSessionDescriptionInit;
        const collision = d.type === "offer" && (conn.makingOffer || pc.signalingState !== "stable");
        conn.ignoreOffer = !conn.polite && collision;
        if (conn.ignoreOffer) return;
        await pc.setRemoteDescription(d);
        for (const c of conn.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        if (d.type === "offer") {
          await pc.setLocalDescription();
          if (pc.localDescription) this.sendSignal(from, { kind: "description", description: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
        }
      } else {
        const cand = (data.candidate ?? undefined) as RTCIceCandidateInit | undefined;
        if (!pc.remoteDescription) {
          if (cand) conn.pending.push(cand);
          return;
        }
        try {
          await pc.addIceCandidate(cand);
        } catch (e) {
          if (!conn.ignoreOffer) console.warn("候補を追加できませんでした", e);
        }
      }
    } catch (e) {
      console.warn("合図の処理に失敗しました", e);
    }
  }

  disconnect(peerId: string) {
    const c = this.conns.get(peerId);
    if (!c) return;
    c.pc.close();
    this.conns.delete(peerId);
    this.emit();
  }

  /** 送る track を足す（全員に） */
  addTrack(track: MediaStreamTrack, stream: MediaStream) {
    if (this.local.some((l) => l.track === track)) return;
    this.local.push({ track, stream });
    for (const c of this.conns.values()) c.senders.set(track.id, c.pc.addTrack(track, stream));
  }

  /** 送る track をやめる（全員に） */
  removeTrack(track: MediaStreamTrack) {
    this.local = this.local.filter((l) => l.track !== track);
    for (const c of this.conns.values()) {
      const s = c.senders.get(track.id);
      if (s) {
        try {
          c.pc.removeTrack(s);
        } catch {
          /* 閉じた接続 */
        }
        c.senders.delete(track.id);
      }
    }
  }

  /** 同じ種類の track を差し替える（カメラを切り替えたときなど。つなぎ直さない） */
  async replaceTrack(oldTrack: MediaStreamTrack, newTrack: MediaStreamTrack, stream: MediaStream) {
    const idx = this.local.findIndex((l) => l.track === oldTrack);
    if (idx < 0) return this.addTrack(newTrack, stream);
    this.local[idx] = { track: newTrack, stream };
    for (const c of this.conns.values()) {
      const s = c.senders.get(oldTrack.id);
      if (s) {
        await s.replaceTrack(newTrack).catch(() => {});
        c.senders.delete(oldTrack.id);
        c.senders.set(newTrack.id, s);
      }
    }
  }

  close() {
    for (const c of this.conns.values()) c.pc.close();
    this.conns.clear();
    this.local = [];
    this.emit();
  }
}

/** カメラ・マイクを取る。取れなかったものは無しにする（カメラが無い PC、許可しなかったなど） */
const DEVICE_KEYS = { audioinput: "learnize.micDevice", videoinput: "learnize.camDevice" } as const;
export type DeviceKind = keyof typeof DEVICE_KEYS;

/** 選んだカメラ・マイク（この端末のブラウザにだけ覚える） */
export function preferredDevice(kind: DeviceKind): string | null {
  try {
    return localStorage.getItem(DEVICE_KEYS[kind]);
  } catch {
    return null;
  }
}
export function setPreferredDevice(kind: DeviceKind, id: string | null) {
  try {
    if (id) localStorage.setItem(DEVICE_KEYS[kind], id);
    else localStorage.removeItem(DEVICE_KEYS[kind]);
  } catch {
    // 保存できなくても続ける
  }
}
/** 使えるカメラ・マイクの一覧（許可の後でないと名前が空のことがある） */
export async function listDevices(kind: DeviceKind): Promise<{ id: string; label: string }[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === kind && d.deviceId)
    .map((d, i) => ({ id: d.deviceId, label: d.label || (kind === "videoinput" ? `カメラ ${i + 1}` : `マイク ${i + 1}`) }));
}

export async function getLocalMedia(want: { audio: boolean; video: boolean }): Promise<{ stream: MediaStream; error: string | null }> {
  const stream = new MediaStream();
  if (!navigator.mediaDevices?.getUserMedia) return { stream, error: "このブラウザではカメラ・マイクを使えません（https で開いているか確かめてください）" };
  const errors: string[] = [];
  const camId = preferredDevice("videoinput");
  const micId = preferredDevice("audioinput");
  // 選んだ機器が無くなっていても失敗しないよう ideal で指定する
  const video: MediaTrackConstraints = {
    width: { ideal: 640 },
    height: { ideal: 480 },
    frameRate: { ideal: 24, max: 30 },
    ...(camId ? { deviceId: { ideal: camId } } : { facingMode: "user" }),
  };
  const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(micId ? { deviceId: { ideal: micId } } : {}) };
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: want.audio ? audio : false, video: want.video ? video : false });
    s.getTracks().forEach((t) => stream.addTrack(t));
  } catch {
    // 片方だけなら取れることがある
    if (want.audio) {
      try {
        (await navigator.mediaDevices.getUserMedia({ audio })).getTracks().forEach((t) => stream.addTrack(t));
      } catch {
        errors.push("マイク");
      }
    }
    if (want.video) {
      try {
        (await navigator.mediaDevices.getUserMedia({ video })).getTracks().forEach((t) => stream.addTrack(t));
      } catch {
        errors.push("カメラ");
      }
    }
  }
  return { stream, error: errors.length ? `${errors.join("と")}を使えませんでした。ブラウザの設定で許可してください` : null };
}

export const canShareScreen = () => typeof navigator !== "undefined" && !!navigator.mediaDevices && "getDisplayMedia" in navigator.mediaDevices;
