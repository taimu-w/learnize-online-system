/**
 * 自習室の接続（WebSocket と、会話のグループの人との音声の P2P）。
 * サーバーから届いた人・位置・会話のグループを持ち、同じグループの人とだけ音声をつなぐ。
 * 位置は毎フレーム変わるので state ではなく ref に持つ（描くときに読む）
 */
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { RealtimeSocket, type SocketStatus } from "../rtc/socket";
import { getLocalMedia, PeerMesh, startRelayReporter, type RemoteMedia } from "../rtc/mesh";
import type { StudySpaceView } from "../../shared/room-types";
import type { PeerInfo, ServerMsg } from "../../shared/realtime-types";
import type { Avatar, SelfPos } from "./scene";

/** ICE サーバーを取れなかったとき（STUN だけ） */
const FALLBACK_ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }], turn: false };
/** リアクションを出しておく時間 */
const BUBBLE_MS = 3000;

export function useStudyRoom(view: StudySpaceView, initialMic: boolean, onEnd: (reason: string) => void) {
  const socketRef = useRef<RealtimeSocket | null>(null);
  const meshRef = useRef<PeerMesh | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const iceRef = useRef<RTCIceServer[]>([]);
  /** 自分の接続の ID（サーバーが決める） */
  const selfRef = useRef<string>("");
  const avatars = useRef(new Map<string, Avatar>());
  const me = useRef<SelfPos>({ x: 0, y: 0, tx: 0, ty: 0, placed: false, path: [] });
  const groupsRef = useRef<string[][]>([]);
  const bubbles = useRef(new Map<string, { emoji: string; until: number }>());
  const [status, setStatus] = useState<SocketStatus>("connecting");
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [groups, setGroups] = useState<string[][]>([]);
  const [remotes, setRemotes] = useState<RemoteMedia[]>([]);
  const [mic, setMic] = useState(initialMic);
  const [closesAt, setClosesAt] = useState<string | null>(view.closesAt);
  const [maxTalkers, setMaxTalkers] = useState(view.maxTalkers);
  const [notice, setNotice] = useState<string | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);

  useEffect(() => {
    let disposed = false;
    const socket = new RealtimeSocket();
    socketRef.current = socket;
    const offStatus = socket.onStatus(setStatus);
    const stopRelay = startRelayReporter(() => meshRef.current, (seconds, bytes) => socket.send({ t: "relay", seconds, bytes }));
    const upsert = (p: PeerInfo) => {
      const cur = avatars.current.get(p.id);
      avatars.current.set(p.id, { peer: p, dx: cur?.dx ?? p.x ?? 0, dy: cur?.dy ?? p.y ?? 0, walking: cur?.walking ?? false, dir: cur?.dir ?? "down", dist: cur?.dist ?? 0 });
      // 自分の最初の位置はサーバーが決める
      if (p.id === selfRef.current && !me.current.placed && p.x !== undefined && p.y !== undefined) {
        me.current = { x: p.x, y: p.y, tx: p.x, ty: p.y, placed: true, path: [] };
      }
    };
    const syncPeers = () => setPeers([...avatars.current.values()].map((a) => a.peer));
    // 自分のグループの人とだけ音声をつなぎ、グループから外れた人とは切る
    const applyGroups = (g: string[][]) => {
      groupsRef.current = g;
      setGroups(g);
      const mesh = meshRef.current;
      if (!mesh) return;
      const mine = g.find((x) => x.includes(selfRef.current)) ?? [];
      for (const id of mine) if (id !== selfRef.current) mesh.connect(id);
      for (const id of mesh.peerIds()) if (!mine.includes(id)) mesh.disconnect(id);
    };
    const off = socket.onMessage((m: ServerMsg) => {
      switch (m.t) {
        case "joined": {
          // 入り直したときも、ここで最初から作り直す（話さない・ひとことは保つ）
          selfRef.current = m.self;
          me.current.placed = false;
          avatars.current.clear();
          for (const p of m.peers) upsert(p);
          meshRef.current?.close();
          meshRef.current = new PeerMesh(m.self, iceRef.current, (to, data) => socket.send({ t: "signal", to, data }), setRemotes);
          const local = localRef.current;
          if (local) for (const t of local.getAudioTracks()) meshRef.current.addTrack(t, local);
          if (m.closesAt !== undefined) setClosesAt(m.closesAt);
          if (m.maxTalkers) setMaxTalkers(m.maxTalkers);
          applyGroups(m.groups ?? []);
          syncPeers();
          return;
        }
        case "peer-join":
        case "peer-update":
          upsert(m.peer);
          syncPeers();
          return;
        case "peer-leave":
          avatars.current.delete(m.id);
          meshRef.current?.disconnect(m.id);
          syncPeers();
          return;
        case "peer-move": {
          const a = avatars.current.get(m.id);
          if (a) a.peer = { ...a.peer, x: m.x, y: m.y };
          return;
        }
        case "groups":
          applyGroups(m.groups);
          return;
        case "signal":
          void meshRef.current?.handleSignal(m.from, m.data);
          return;
        case "react":
          bubbles.current.set(m.from, { emoji: m.emoji, until: Date.now() + BUBBLE_MS });
          return;
        case "closed":
          onEnd(m.reason);
          return;
        case "error":
          if (m.code === "NOT_OPEN" || m.code === "FORBIDDEN" || m.code === "UNAUTHORIZED") onEnd(m.message);
          else setNotice(m.message);
          return;
      }
    });
    (async () => {
      const [ice, local] = await Promise.all([api.rooms.ice().catch(() => FALLBACK_ICE), getLocalMedia({ audio: true, video: false })]);
      if (disposed) {
        local.stream.getTracks().forEach((t) => t.stop());
        return;
      }
      iceRef.current = ice.iceServers as RTCIceServer[];
      localRef.current = local.stream;
      setLocalStream(local.stream);
      const hasMic = local.stream.getAudioTracks().length > 0;
      local.stream.getAudioTracks().forEach((t) => (t.enabled = initialMic));
      if (!hasMic) {
        setMic(false);
        if (local.error) setNotice(`${local.error}（聞くことはできます）`);
      }
      socket.join("study", { mic: hasMic && initialMic, cam: false, screen: null });
    })();
    return () => {
      disposed = true;
      stopRelay();
      off();
      offStatus();
      socket.leave();
      socket.close();
      meshRef.current?.close();
      localRef.current?.getTracks().forEach((t) => t.stop());
    };
    // 入ったときに1回だけつなぐ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // マイクのオン・オフをほかの人に知らせる
  useEffect(() => {
    const media = { mic, cam: false, screen: null };
    socketRef.current?.updateMedia(media);
    socketRef.current?.send({ t: "media", media });
  }, [mic]);

  /** マイクを切り替える（マイクが無ければお知らせを出す） */
  const toggleMic = () => {
    const tracks = localRef.current?.getAudioTracks() ?? [];
    if (tracks.length === 0) {
      setNotice("マイクを使えません。ブラウザの設定で許可して、入り直してください");
      return;
    }
    tracks.forEach((t) => (t.enabled = !mic));
    setMic(!mic);
  };

  return {
    socketRef,
    selfRef,
    avatars,
    me,
    groupsRef,
    bubbles,
    status,
    peers,
    groups,
    remotes,
    mic,
    toggleMic,
    closesAt,
    maxTalkers,
    notice,
    setNotice,
    localStream,
  };
}
