/**
 * リフレクションのルーム・自習室の会議室の接続（WebSocket と、ほかの人とのビデオ・音声の P2P）。
 * 入っている人、ホワイトボード、ルームのチャット、リアクション、授業の流れ（前の授業が延びた・次の生徒が待っている）を持ち、
 * マイク・カメラ・画面共有の切り替えと、ホワイトボードの操作を送る関数を返す。画面は RoomCall.tsx
 */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { api } from "../api";
import { RealtimeSocket, type SocketStatus } from "../rtc/socket";
import { getLocalMedia, PeerMesh, startRelayReporter, type RemoteMedia } from "../rtc/mesh";
import { applyWbOp, emptyBoard, type WbBoard, type WbItem, type WbOp } from "../../shared/whiteboard";
import type { ChannelKey, LessonFlow, LessonRoomInfo, MediaState, MeetingRoomInfo, PeerInfo, RoomChatMessage, ServerMsg } from "../../shared/realtime-types";

/** 大きく出すもの: ホワイトボード・ビデオ・画面共有 */
export type Mode = "board" | "video" | "screen";

/** ICE サーバーを取れなかったとき（STUN だけ） */
const FALLBACK_ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }], turn: false };
/** リアクションを出しておく時間 */
const REACTION_MS = 3500;

/** channel: リフレクションのルーム（lesson:授業ID）か、自習室の会議室（meeting:会議室ID） */
export function useLessonCall(channel: ChannelKey, initial: { mic: boolean; cam: boolean }, onEnd: (reason: string) => void) {
  const socketRef = useRef<RealtimeSocket | null>(null);
  const meshRef = useRef<PeerMesh | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const screenRef = useRef<MediaStream | null>(null);
  const iceRef = useRef<RTCIceServer[] | null>(null);
  const [status, setStatus] = useState<SocketStatus>("connecting");
  const [selfId, setSelfId] = useState("");
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [remotes, setRemotes] = useState<RemoteMedia[]>([]);
  const [info, setInfo] = useState<LessonRoomInfo | null>(null);
  const [meeting, setMeeting] = useState<MeetingRoomInfo | null>(null);
  const [flow, setFlow] = useState<LessonFlow | null>(null);
  // ボードは ref に持つ（自分の操作を当てて送るのを1回だけにするため）。変わったら描き直す
  const boardRef = useRef<WbBoard>(emptyBoard());
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const setBoard = useCallback((b: WbBoard) => {
    boardRef.current = b;
    redraw();
  }, []);
  const board = boardRef.current;
  const [drafts, setDrafts] = useState<Map<string, WbItem>>(new Map());
  const [page, setPage] = useState(0);
  const [chat, setChat] = useState<RoomChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [mic, setMic] = useState(initial.mic);
  const [cam, setCam] = useState(initial.cam);
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [mode, setMode] = useState<Mode>("board");
  const [notice, setNotice] = useState<string | null>(null);
  const [reactions, setReactions] = useState<{ id: number; emoji: string; name: string }[]>([]);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const peersRef = useRef(peers);
  peersRef.current = peers;

  const media = useCallback((): MediaState => ({ mic, cam, screen: screenRef.current?.id ?? null }), [mic, cam]);

  // 接続とカメラ・マイク
  useEffect(() => {
    let disposed = false;
    const socket = new RealtimeSocket();
    socketRef.current = socket;
    const offStatus = socket.onStatus(setStatus);
    const stopRelay = startRelayReporter(() => meshRef.current, (seconds, bytes) => socket.send({ t: "relay", seconds, bytes }));

    const startMesh = (self: string) => {
      meshRef.current?.close();
      const mesh = new PeerMesh(self, iceRef.current ?? [], (to, data) => socket.send({ t: "signal", to, data }), setRemotes);
      meshRef.current = mesh;
      const local = localRef.current;
      if (local) for (const t of local.getTracks()) mesh.addTrack(t, local);
      const sc = screenRef.current;
      if (sc) for (const t of sc.getVideoTracks()) mesh.addTrack(t, sc);
      return mesh;
    };

    const off = socket.onMessage((m: ServerMsg) => {
      switch (m.t) {
        case "joined": {
          setSelfId(m.self);
          setPeers(m.peers);
          if (m.board) setBoard(m.board);
          if (m.chat) setChat(m.chat);
          if (m.lesson) setInfo(m.lesson);
          // 終わりの時刻は、端末の時計に合わせて直す（端末の時計がずれていても残り時間が合うように）
          if (m.meeting) setMeeting({ ...m.meeting, myEndsAt: new Date(Date.now() + new Date(m.meeting.myEndsAt).getTime() - new Date(m.meeting.serverNow).getTime()).toISOString() });
          setDrafts(new Map());
          const mesh = startMesh(m.self);
          for (const p of m.peers) mesh.connect(p.id);
          setNotice(null);
          return;
        }
        case "peer-join":
          setPeers((ps) => [...ps.filter((p) => p.id !== m.peer.id), m.peer]);
          meshRef.current?.connect(m.peer.id);
          if (m.peer.role === "ADMIN") setNotice("管理者が入室しました");
          return;
        case "peer-leave":
          setPeers((ps) => ps.filter((p) => p.id !== m.id));
          meshRef.current?.disconnect(m.id);
          setDrafts((d) => {
            const n = new Map(d);
            n.delete(m.id);
            return n;
          });
          return;
        case "peer-update": {
          const before = peersRef.current.find((p) => p.id === m.peer.id);
          setPeers((ps) => ps.map((p) => (p.id === m.peer.id ? m.peer : p)));
          // 講師が画面共有を始めたら、画面共有を大きく出す
          if (m.peer.media.screen && !before?.media.screen) setMode("screen");
          if (!m.peer.media.screen && before?.media.screen) setMode((md) => (md === "screen" ? "board" : md));
          return;
        }
        case "signal":
          void meshRef.current?.handleSignal(m.from, m.data);
          return;
        case "chat":
          setChat((c) => [...c.slice(-199), m.message]);
          if (!chatOpenRef.current) setUnread((u) => u + 1);
          return;
        case "wb": {
          const next = applyWbOp(boardRef.current, m.op);
          if (next) setBoard(next);
          return;
        }
        case "wb-draft":
          setDrafts((d) => {
            const n = new Map(d);
            if (m.item) n.set(m.from, m.item);
            else n.delete(m.from);
            return n;
          });
          return;
        case "wb-goto":
          setPage(m.page);
          setMode("board");
          return;
        case "react": {
          const name = peersRef.current.find((p) => p.id === m.from)?.name ?? "自分";
          const id = Date.now() + Math.random();
          setReactions((r) => [...r, { id, emoji: m.emoji, name }]);
          setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), REACTION_MS);
          return;
        }
        case "flow":
          setFlow(m.flow);
          return;
        case "closed":
          onEnd(m.reason);
          return;
        case "error":
          if (m.code === "FORBIDDEN" || m.code === "NOT_OPEN" || m.code === "UNAUTHORIZED") onEnd(m.message);
          else setNotice(m.message);
          return;
      }
    });

    (async () => {
      const [ice, local] = await Promise.all([
        api.rooms.ice().catch(() => FALLBACK_ICE),
        getLocalMedia({ audio: true, video: initial.cam }),
      ]);
      if (disposed) {
        local.stream.getTracks().forEach((t) => t.stop());
        return;
      }
      iceRef.current = ice.iceServers as RTCIceServer[];
      localRef.current = local.stream;
      local.stream.getAudioTracks().forEach((t) => (t.enabled = initial.mic));
      setLocalStream(local.stream);
      if (local.error) setNotice(local.error);
      const hasMic = local.stream.getAudioTracks().length > 0;
      const hasCam = local.stream.getVideoTracks().length > 0;
      if (!hasMic) setMic(false);
      if (!hasCam) setCam(false);
      const m: MediaState = { mic: hasMic && initial.mic, cam: hasCam && initial.cam, screen: null };
      socket.join(channel, m);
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
      screenRef.current?.getTracks().forEach((t) => t.stop());
    };
    // ルームごとに1回つなぐ（初めのカメラ・マイクは入ったときの選択）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel]);

  // 自分の状態（マイク・カメラ・画面共有）をほかの人に知らせる
  useEffect(() => {
    const m = media();
    socketRef.current?.updateMedia(m);
    socketRef.current?.send({ t: "media", media: m });
  }, [media, screen]);

  const toggleMic = () => {
    const tracks = localRef.current?.getAudioTracks() ?? [];
    if (tracks.length === 0) {
      setNotice("マイクを使えません。ブラウザの設定で許可して、入り直してください");
      return;
    }
    tracks.forEach((t) => (t.enabled = !mic));
    setMic(!mic);
  };

  const toggleCam = async () => {
    const local = localRef.current;
    if (!local) return;
    const tracks = local.getVideoTracks();
    if (tracks.length === 0) {
      // まだカメラを取っていない → 取って送る
      const r = await getLocalMedia({ audio: false, video: true });
      const t = r.stream.getVideoTracks()[0];
      if (!t) {
        setNotice(r.error ?? "カメラを使えません");
        return;
      }
      local.addTrack(t);
      meshRef.current?.addTrack(t, local);
      setLocalStream(new MediaStream(local.getTracks()));
      setCam(true);
      return;
    }
    tracks.forEach((t) => (t.enabled = !cam));
    setCam(!cam);
  };

  const toggleScreen = async () => {
    if (screenRef.current) {
      const s = screenRef.current;
      s.getTracks().forEach((t) => {
        meshRef.current?.removeTrack(t);
        t.stop();
      });
      screenRef.current = null;
      setScreen(null);
      setMode((m) => (m === "screen" ? "board" : m));
      return;
    }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 10, max: 15 } }, audio: false });
      const track = s.getVideoTracks()[0];
      if (!track) return;
      track.contentHint = "detail";
      track.onended = () => {
        if (screenRef.current === s) void toggleScreen();
      };
      screenRef.current = s;
      meshRef.current?.addTrack(track, s);
      setScreen(s);
      setMode("screen");
    } catch {
      // 共有をやめた（選ばなかった）
    }
  };

  const sendOp = useCallback(
    (op: WbOp) => {
      const next = applyWbOp(boardRef.current, op);
      if (!next) {
        setNotice("ホワイトボードにこれ以上置けません（ページを消すか、新しいページを使ってください）");
        return;
      }
      setBoard(next);
      socketRef.current?.send({ t: "wb", op });
    },
    [setBoard],
  );
  const sendDraft = useCallback((item: WbItem | null) => socketRef.current?.send({ t: "wb-draft", item }), []);

  return {
    socketRef,
    status,
    selfId,
    peers,
    remotes,
    info,
    meeting,
    flow,
    board,
    drafts,
    page,
    setPage,
    chat,
    chatOpen,
    setChatOpen,
    unread,
    setUnread,
    mic,
    cam,
    screen,
    localStream,
    mode,
    setMode,
    notice,
    setNotice,
    reactions,
    toggleMic,
    toggleCam,
    toggleScreen,
    sendOp,
    sendDraft,
  };
}
