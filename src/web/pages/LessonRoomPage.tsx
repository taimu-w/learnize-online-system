/**
 * リフレクションの専用ルーム（担当の講師と生徒。塾長も入れる）。
 * ビデオ・音声（P2P）、ホワイトボード（LaTeX 可）、ルームのチャット、画面共有（講師だけ）。
 * 録画・スナップショットはしない。ホワイトボードとチャットは保存しない（ルームが閉じると消える）
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { formatDateTime } from "../format";
import { MathText } from "../MathText";
import { RealtimeSocket, type SocketStatus } from "../rtc/socket";
import { canShareScreen, getLocalMedia, PeerMesh, preferredDevice, setPreferredDevice, type RemoteMedia } from "../rtc/mesh";
import { ControlButton, DevicePicker, MicMeter, StreamAudio, StreamVideo, useSpeaking, VideoTile } from "../room/media-ui";
import { Whiteboard } from "../room/Whiteboard";
import { applyWbOp, emptyBoard, type WbBoard, type WbItem, type WbOp } from "../../shared/whiteboard";
import type { LessonFlow, LessonRoomInfo, MediaState, PeerInfo, RoomChatMessage, ServerMsg } from "../../shared/realtime-types";
import type { LessonRoomView } from "../../shared/room-types";
import { ROLE_LABEL, type Role } from "../../shared/roles";
import { toJst } from "../../shared/time";

const hhmm = (iso: string) => {
  const p = toJst(new Date(iso));
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};

function backPath(role: Role) {
  return role === "ADMIN" ? "/admin/rooms" : role === "TEACHER" ? "/teacher" : "/student";
}

export function LessonRoomPage() {
  const { lessonId = "" } = useParams();
  const { me } = useAuth();
  const [view, setView] = useState<LessonRoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const [wantMic, setWantMic] = useState(true);
  const [wantCam, setWantCam] = useState(me?.role !== "ADMIN");

  const load = useCallback(() => {
    api.rooms
      .lesson(lessonId)
      .then((v) => {
        setView(v);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, [lessonId]);
  useEffect(() => {
    load();
    if (joined) return;
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load, joined]);

  if (!me) return null;
  if (ended)
    return (
      <EndedScreen role={me.role} reason={ended} lessonId={lessonId} onRejoin={() => {
        setEnded(null);
        load();
      }} />
    );
  if (joined && view) return <RoomCall lessonId={lessonId} role={me.role} initial={{ mic: wantMic, cam: wantCam }} onEnd={(r) => { setJoined(false); setEnded(r); }} />;

  return (
    <div className="min-h-[100dvh] bg-slate-900 px-4 py-6 text-white">
      <div className="mx-auto max-w-lg space-y-4">
        <Link to={backPath(me.role)} className="text-sm text-slate-300 hover:text-white">
          ← 戻る
        </Link>
        <h1 className="text-xl font-bold">リフレクションのルーム</h1>
        {error && <p className="rounded-lg bg-red-500/20 px-3 py-2 text-sm text-red-200">{error}</p>}
        {view && (
          <>
            <div className="rounded-2xl bg-slate-800 p-4">
              <div className="text-2xl font-bold">
                {hhmm(view.startAt)}〜{hhmm(view.endAt)} {view.subjectName}
              </div>
              <div className="mt-1 text-sm text-slate-300">
                {formatDateTime(view.startAt).replace(/\s?\d{2}:\d{2}$/, "")}　講師 {view.teacherName}　生徒 {view.studentName}
              </div>
              <div className="mt-3 text-sm">
                {view.inside.length === 0 ? (
                  <span className="text-slate-400">まだ誰も入っていません</span>
                ) : (
                  <span>入室中: {view.inside.map((p) => `${ROLE_LABEL[p.role]} ${p.name}`).join("、")}</span>
                )}
              </div>
            </div>
            <Preview mic={wantMic} cam={wantCam} onMic={setWantMic} onCam={setWantCam} />
            {view.flow.teacherElsewhere && me.role !== "TEACHER" && !view.inside.some((p) => p.role === "TEACHER") && (
              <p className="rounded-lg bg-amber-500/20 px-3 py-2 text-sm text-amber-100">
                講師は前の授業（{hhmm(view.flow.teacherElsewhere.startAt)}〜）が延びています。入室して少しお待ちください。
              </p>
            )}
            {view.blockedReason ? (
              <p className="rounded-lg bg-amber-500/20 px-3 py-3 text-center text-amber-100">{view.blockedReason}</p>
            ) : (
              <button type="button" onClick={() => setJoined(true)} className="w-full rounded-xl bg-sky-500 px-4 py-4 text-lg font-bold hover:bg-sky-400">
                入室する
              </button>
            )}
            {me.role === "ADMIN" && <p className="text-xs text-slate-400">塾長が入室すると、講師と生徒の画面に「塾長が入室しています」と出ます。録画・スナップショットはしません。</p>}
            <p className="text-xs text-slate-400">
              ルームには開始の少し前から入れます。終了時刻を過ぎて講師と生徒の両方が退室すると、しばらくして閉じます。ホワイトボードとチャットは保存されません。
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/** 入る前のカメラ・マイクの確認 */
function Preview({ mic, cam, onMic, onCam }: { mic: boolean; cam: boolean; onMic: (v: boolean) => void; onCam: (v: boolean) => void }) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [camDevice, setCamDevice] = useState(() => preferredDevice("videoinput") ?? "");
  const [micDevice, setMicDevice] = useState(() => preferredDevice("audioinput") ?? "");
  useEffect(() => {
    let s: MediaStream | null = null;
    let cancelled = false;
    if (!cam && !mic) {
      setStream(null);
      setErr(null);
      return;
    }
    getLocalMedia({ audio: mic, video: cam }).then((r) => {
      if (cancelled) {
        r.stream.getTracks().forEach((t) => t.stop());
        return;
      }
      s = r.stream;
      setStream(r.stream);
      setErr(r.error);
    });
    return () => {
      cancelled = true;
      s?.getTracks().forEach((t) => t.stop());
    };
  }, [cam, mic, camDevice, micDevice]);
  return (
    <div className="space-y-2">
      <div className="relative aspect-video overflow-hidden rounded-2xl bg-slate-800">
        {cam && stream && stream.getVideoTracks().length > 0 ? (
          <StreamVideo stream={stream} mirror className="h-full w-full" />
        ) : (
          <div className="flex h-full items-center justify-center text-slate-400">カメラは切れています</div>
        )}
      </div>
      {err && <p className="text-sm text-amber-300">{err}</p>}
      <div className="flex justify-center gap-2">
        <ControlButton on={mic} onClick={() => onMic(!mic)} label={mic ? "マイク オン" : "マイク オフ"}>
          {mic ? "🎙️" : "🔇"}
        </ControlButton>
        <ControlButton on={cam} onClick={() => onCam(!cam)} label={cam ? "カメラ オン" : "カメラ オフ"}>
          {cam ? "📷" : "🚫"}
        </ControlButton>
      </div>
      {mic && <MicMeter stream={stream} />}
      <DevicePicker kind="videoinput" value={camDevice} refreshKey={stream} onChange={(id) => { setPreferredDevice("videoinput", id || null); setCamDevice(id); }} />
      <DevicePicker kind="audioinput" value={micDevice} refreshKey={stream} onChange={(id) => { setPreferredDevice("audioinput", id || null); setMicDevice(id); }} />
    </div>
  );
}


function EndedScreen({ role, reason, lessonId, onRejoin }: { role: Role; reason: string; lessonId: string; onRejoin: () => void }) {
  const nav = useNavigate();
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-slate-900 px-4 text-white">
      <div className="w-full max-w-sm space-y-4 text-center">
        <p className="text-lg font-bold">{reason}</p>
        {role !== "ADMIN" && (
          <Link
            to={role === "TEACHER" ? `/teacher/reflections?lesson=${lessonId}` : `/student/reflections?lesson=${lessonId}`}
            className="block rounded-xl bg-sky-500 px-4 py-3 font-bold hover:bg-sky-400"
          >
            振り返りを書く
          </Link>
        )}
        <button type="button" onClick={onRejoin} className="block w-full rounded-xl bg-slate-700 px-4 py-3 font-semibold hover:bg-slate-600">
          もう一度入る
        </button>
        <button type="button" onClick={() => nav(backPath(role))} className="block w-full rounded-xl px-4 py-3 text-slate-300 hover:text-white">
          ホームに戻る
        </button>
      </div>
    </div>
  );
}

type Mode = "board" | "video" | "screen";

function RoomCall({ lessonId, role, initial, onEnd }: { lessonId: string; role: Role; initial: { mic: boolean; cam: boolean }; onEnd: (reason: string) => void }) {
  const { me } = useAuth();
  const myName = me ? `${me.familyName} ${me.givenName}`.trim() || ROLE_LABEL[role] : "";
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
  const [now, setNow] = useState(Date.now());
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const peersRef = useRef(peers);
  peersRef.current = peers;

  const media = useCallback((): MediaState => ({ mic, cam, screen: screenRef.current?.id ?? null }), [mic, cam]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  // 接続とカメラ・マイク
  useEffect(() => {
    let disposed = false;
    const socket = new RealtimeSocket();
    socketRef.current = socket;
    const offStatus = socket.onStatus(setStatus);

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
          setDrafts(new Map());
          const mesh = startMesh(m.self);
          for (const p of m.peers) mesh.connect(p.id);
          setNotice(null);
          return;
        }
        case "peer-join":
          setPeers((ps) => [...ps.filter((p) => p.id !== m.peer.id), m.peer]);
          meshRef.current?.connect(m.peer.id);
          if (m.peer.role === "ADMIN") setNotice("塾長が入室しました");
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
          setTimeout(() => setReactions((r) => r.filter((x) => x.id !== id)), 3500);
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
        api.rooms.ice().catch(() => ({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }], turn: false })),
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
      socket.join(`lesson:${lessonId}`, m);
    })();

    return () => {
      disposed = true;
      off();
      offStatus();
      socket.leave();
      socket.close();
      meshRef.current?.close();
      localRef.current?.getTracks().forEach((t) => t.stop());
      screenRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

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

  const leave = () => {
    if (!confirm("ルームから退室しますか？")) return;
    onEnd("ルームから退室しました");
  };

  // 相手のメディア（カメラ・画面共有）
  const tiles = peers.map((p) => {
    const r = remotes.find((x) => x.peerId === p.id);
    const streams = r ? [...r.streams.values()] : [];
    const camStream = streams.find((s) => s.id !== p.media.screen) ?? null;
    const screenStream = p.media.screen ? (r?.streams.get(p.media.screen) ?? null) : null;
    return { peer: p, camStream, screenStream, state: r?.state };
  });
  const remoteScreen = tiles.find((t) => t.screenStream)?.screenStream ?? null;
  const shownScreen = screen ?? remoteScreen;
  const speaking = useSpeaking(useMemo(() => [{ id: "self", stream: localStream }, ...tiles.map((t) => ({ id: t.peer.id, stream: t.camStream }))], [localStream, tiles.map((t) => `${t.peer.id}:${t.camStream?.id}`).join(",")])); // eslint-disable-line react-hooks/exhaustive-deps
  const adminInside = peers.some((p) => p.role === "ADMIN");

  // 遅れて始まったら（前の授業が延びたなど）、終わりもその分ずらして表示する
  const delayMs = info && flow?.startedAt ? Math.max(0, new Date(flow.startedAt).getTime() - new Date(info.startAt).getTime()) : 0;
  const delayMin = Math.floor(delayMs / 60_000);
  const endAt = info ? new Date(info.endAt).getTime() + delayMin * 60_000 : null;
  const teacherHere = role === "TEACHER" || peers.some((p) => p.role === "TEACHER");
  const timeLabel = endAt === null ? "" : now < endAt ? `あと${Math.ceil((endAt - now) / 60_000)}分` : `終了時刻を${Math.floor((now - endAt) / 60_000)}分過ぎています`;

  const videoGrid = (big: boolean) => (
    <div className={big ? "grid h-full auto-rows-fr gap-2 sm:grid-cols-2" : "flex gap-2 overflow-x-auto lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden"}>
      {tiles.map((t) => (
        <VideoTile
          key={t.peer.id}
          stream={t.camStream}
          name={t.peer.name}
          role={t.peer.role}
          cam={t.peer.media.cam}
          mic={t.peer.media.mic}
          state={t.state}
          speaking={speaking.has(t.peer.id)}
          className={big ? "min-h-40" : "aspect-video w-40 shrink-0 lg:w-full"}
        />
      ))}
      <VideoTile stream={localStream} name={myName} role={role} cam={cam} mic={mic} self speaking={speaking.has("self")} className={big ? "min-h-40" : "aspect-video w-40 shrink-0 lg:w-full"} />
    </div>
  );

  return (
    <div className="flex h-[100dvh] flex-col bg-slate-900 text-white">
      {/* 相手の音声 */}
      {tiles.map((t) => (
        <StreamAudio key={t.peer.id} stream={t.camStream} />
      ))}

      <header className="flex items-center gap-2 border-b border-slate-800 px-3 py-2 text-sm">
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">
            {info ? `${hhmm(info.startAt)}〜${hhmm(info.endAt)} ${info.subjectName}` : "リフレクションのルーム"}
            {delayMin > 0 && endAt !== null && <span className="ml-1 text-xs font-normal text-amber-200">（{delayMin}分遅れて開始 → {hhmm(new Date(endAt).toISOString())}まで）</span>}
          </div>
          <div className="truncate text-xs text-slate-400">{info ? `講師 ${info.teacherName}　生徒 ${info.studentName}` : ""}</div>
        </div>
        {timeLabel && <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${endAt !== null && now >= endAt ? "bg-amber-500/30 text-amber-100" : "bg-slate-700"}`}>{timeLabel}</span>}
        {adminInside && <span className="shrink-0 rounded-full bg-violet-600 px-2 py-0.5 text-xs font-semibold">塾長が入室しています</span>}
        {status !== "open" && <span className="shrink-0 rounded-full bg-amber-600 px-2 py-0.5 text-xs">{status === "reconnecting" ? "つなぎ直しています…" : "接続中…"}</span>}
      </header>

      {flow?.teacherElsewhere && !teacherHere && (
        <div className="bg-amber-700/80 px-3 py-1.5 text-sm">
          講師は前の授業（{hhmm(flow.teacherElsewhere.startAt)}〜）が延びています。もう少しお待ちください。遅れて始まった分、終わりの時刻もずらします
        </div>
      )}
      {role === "TEACHER" && flow?.nextWaiting && (
        <div className="bg-sky-800/90 px-3 py-1.5 text-sm">
          次の授業（{hhmm(flow.nextWaiting.startAt)} {flow.nextWaiting.subjectName} {flow.nextWaiting.studentName}）の生徒がルームで待っています
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 bg-sky-900/80 px-3 py-1.5 text-sm">
          <span className="flex-1">{notice}</span>
          <button type="button" className="text-xs text-sky-200" onClick={() => setNotice(null)}>
            閉じる
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 lg:flex-row">
        {/* 大きく出すもの */}
        <main className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex gap-1 text-xs">
            {(
              [
                ["board", "ホワイトボード"],
                ["video", "ビデオ"],
                ...(shownScreen ? [["screen", "画面共有"] as const] : []),
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-full px-3 py-1 font-semibold ${mode === m ? "bg-white text-slate-900" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative min-h-0 flex-1">
            {mode === "board" && (
              <div className="h-full text-slate-900">
                <Whiteboard
                  board={board}
                  page={Math.min(page, board.pages - 1)}
                  onPage={setPage}
                  onOp={sendOp}
                  onDraft={sendDraft}
                  drafts={drafts}
                  selfId={selfId || "me"}
                  canLead={role !== "STUDENT"}
                  onLead={(p) => socketRef.current?.send({ t: "wb-goto", page: p })}
                />
              </div>
            )}
            {mode === "video" && videoGrid(true)}
            {mode === "screen" &&
              (shownScreen ? (
                <div className="flex h-full flex-col">
                  <StreamVideo stream={shownScreen} contain className="h-full w-full rounded-xl bg-black" />
                  {screen && <p className="mt-1 text-center text-xs text-slate-400">あなたの画面を共有しています</p>}
                </div>
              ) : (
                <p className="p-8 text-center text-slate-400">画面共有はありません</p>
              ))}
          </div>
        </main>

        {/* ビデオの列（ビデオを大きく出していないとき） */}
        {mode !== "video" && <aside className="shrink-0 lg:w-56">{videoGrid(false)}</aside>}

        {/* チャット */}
        {chatOpen && (
          <RoomChat
            messages={chat}
            onSend={(body) => socketRef.current?.send({ t: "chat", body })}
            onClose={() => setChatOpen(false)}
          />
        )}
      </div>

      {/* リアクション */}
      <div className="pointer-events-none fixed bottom-24 left-4 z-30 flex flex-col gap-1">
        {reactions.map((r) => (
          <span key={r.id} className="animate-bounce rounded-full bg-slate-800/90 px-3 py-1 text-sm">
            <span className="text-2xl">{r.emoji}</span> {r.name}
          </span>
        ))}
      </div>

      <footer className="flex items-center justify-center gap-1.5 border-t border-slate-800 px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        <ControlButton on={mic} onClick={toggleMic} label={mic ? "マイク" : "ミュート中"}>
          {mic ? "🎙️" : "🔇"}
        </ControlButton>
        <ControlButton on={cam} onClick={() => void toggleCam()} label={cam ? "カメラ" : "カメラ オフ"}>
          {cam ? "📷" : "🚫"}
        </ControlButton>
        {role === "TEACHER" && canShareScreen() && (
          <ControlButton on={!!screen} onClick={() => void toggleScreen()} label={screen ? "共有をやめる" : "画面共有"}>
            🖥️
          </ControlButton>
        )}
        <ControlButton
          on={chatOpen}
          onClick={() => {
            setChatOpen(!chatOpen);
            setUnread(0);
          }}
          label="チャット"
          badge={chatOpen ? 0 : unread}
        >
          💬
        </ControlButton>
        <ReactionPicker onPick={(e) => socketRef.current?.send({ t: "react", emoji: e })} />
        <ControlButton danger onClick={leave} label="退室">
          🚪
        </ControlButton>
      </footer>
    </div>
  );
}

function ReactionPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <ControlButton onClick={() => setOpen(!open)} label="リアクション">
        👍
      </ControlButton>
      {open && (
        <div className="absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 gap-1 rounded-xl bg-slate-800 p-1.5 shadow-lg ring-1 ring-slate-700">
          {["👍", "👏", "🙋", "❓", "😊", "💡"].map((e) => (
            <button
              key={e}
              type="button"
              className="rounded-lg px-1.5 py-1 text-2xl hover:bg-slate-700"
              onClick={() => {
                onPick(e);
                setOpen(false);
              }}
            >
              {e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function RoomChat({ messages, onSend, onClose }: { messages: RoomChatMessage[]; onSend: (body: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);
  const send = () => {
    const b = text.trim();
    if (!b) return;
    onSend(b);
    setText("");
  };
  return (
    <section className="fixed inset-x-0 bottom-16 z-20 flex h-[55dvh] flex-col rounded-t-2xl bg-white text-slate-900 shadow-2xl lg:static lg:h-auto lg:w-80 lg:rounded-xl" aria-label="ルームのチャット">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <span className="text-sm font-bold">ルームのチャット</span>
        <button type="button" onClick={onClose} className="text-sm text-slate-500">
          閉じる
        </button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-2 text-sm">
        {messages.length === 0 && <p className="text-xs text-slate-400">チャットはまだありません。数式は $x^2$ のように書けます。ルームが閉じると消えます。</p>}
        {messages.map((m) => (
          <div key={m.id}>
            <div className="text-[11px] text-slate-500">
              {ROLE_LABEL[m.role]} {m.name}　{hhmm(m.at)}
            </div>
            <div className="rounded-lg bg-slate-100 px-2 py-1">
              <MathText text={m.body} />
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="flex gap-1 border-t border-slate-200 p-2">
        <textarea
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="メッセージ（Shift+Enter で改行）"
          className="min-h-9 flex-1 resize-none rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
        />
        <button type="button" onClick={send} className="rounded-lg bg-sky-600 px-3 text-sm font-semibold text-white">
          送信
        </button>
      </div>
    </section>
  );
}
