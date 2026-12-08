/**
 * 自習室（アバター空間）。アバターを動かして移動し、近づいた人と話せる（音声は P2P、同時に話せるのは設定の人数まで）。
 * 開いている時間は塾長が曜日ごとに設定。「ルームの入口」に、今日の自分のリフレクションのルームの扉が出る
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { RealtimeSocket, type SocketStatus } from "../rtc/socket";
import { getLocalMedia, PeerMesh, preferredDevice, setPreferredDevice, type RemoteMedia } from "../rtc/mesh";
import { ControlButton, DevicePicker, StreamAudio, useSpeaking } from "../room/media-ui";
import { AVATAR_COLORS, AVATAR_EMOJIS, type AvatarDto, type StudySpaceView } from "../../shared/room-types";
import type { PeerInfo, ServerMsg } from "../../shared/realtime-types";
import { AVATAR_RADIUS, doorRect, findPath, MAP_HEIGHT, MAP_WIDTH, stepToward, TALK_RADIUS, zoneAt, type Rect } from "../../shared/study-map";
import { background, drawAvatar, roundRect } from "../room/study-art";
import { ROLE_LABEL, type Role } from "../../shared/roles";
import { toJst, WEEKDAY_LABELS } from "../../shared/time";

const hhmm = (iso: string) => {
  const p = toJst(new Date(iso));
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};
const homeOf = (role: Role) => (role === "ADMIN" ? "/admin/rooms" : role === "TEACHER" ? "/teacher" : "/student");

export function StudySpacePage() {
  const { me } = useAuth();
  const [v, setV] = useState<StudySpaceView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const [mic, setMic] = useState(true);
  const load = useCallback(() => {
    api.rooms
      .study()
      .then((x) => {
        setV(x);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    load();
    if (inside) return;
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [load, inside]);
  if (!me) return null;
  if (inside && v)
    return (
      <StudySpace
        view={v}
        role={me.role}
        initialMic={mic}
        onEnd={(r) => {
          setInside(false);
          setEnded(r);
          load();
        }}
      />
    );

  const canEnter = v && (v.open || me.role === "ADMIN");
  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-sky-50 to-white px-4 py-6">
      <div className="mx-auto max-w-lg space-y-4">
        <Link to={homeOf(me.role)} className="text-sm text-slate-500 hover:text-slate-800">
          ← 戻る
        </Link>
        <h1 className="text-xl font-bold">自習室</h1>
        {ended && <p className="rounded-lg bg-sky-100 px-3 py-2 text-sm text-sky-900">{ended}</p>}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {v && (
          <>
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              {v.open ? (
                <p className="text-lg font-bold text-emerald-700">開いています{v.closesAt ? `（${hhmm(v.closesAt)} まで）` : ""}</p>
              ) : (
                <p className="text-lg font-bold text-slate-500">
                  今は閉まっています{v.nextOpensAt ? `（次は ${toJst(new Date(v.nextOpensAt)).month}/${toJst(new Date(v.nextOpensAt)).day}（${WEEKDAY_LABELS[toJst(new Date(v.nextOpensAt)).weekday]}）${hhmm(v.nextOpensAt)} から）` : ""}
                </p>
              )}
              <p className="mt-1 text-sm text-slate-600">今いる人: {v.people}人</p>
              <p className="mt-2 text-xs text-slate-500">
                アバターを動かして、近くの人と話せます（同時に話せるのは{v.maxTalkers}人まで）。「もくもくエリア」では話しません。話したくないときは「話さない」にできます。
              </p>
              <details className="mt-2 text-xs text-slate-500">
                <summary className="cursor-pointer">開いている時間</summary>
                <ul className="mt-1">
                  {[1, 2, 3, 4, 5, 6, 0].map((wd) => {
                    const h = v.hours.find((x) => x.weekday === wd);
                    return (
                      <li key={wd}>
                        {WEEKDAY_LABELS[wd]}: {h ? `${h.open}〜${h.close}` : "休み"}
                      </li>
                    );
                  })}
                </ul>
              </details>
            </div>
            <AvatarEditor initial={v.avatar} onSaved={(a) => setV({ ...v, avatar: a })} />
            {canEnter ? (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={mic} onChange={(e) => setMic(e.target.checked)} />
                  マイクをオンにして入る
                </label>
                {mic && <MicChoice />}
                <button
                  type="button"
                  onClick={() => {
                    setEnded(null);
                    setInside(true);
                  }}
                  className="w-full rounded-xl bg-sky-600 px-4 py-4 text-lg font-bold text-white hover:bg-sky-700"
                >
                  自習室に入る
                </button>
                {!v.open && me.role === "ADMIN" && <p className="text-xs text-slate-500">塾長は開いていない時間も入れます（準備・確認用）。</p>}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

export function AvatarEditor({ initial, onSaved }: { initial: AvatarDto; onSaved?: (a: AvatarDto) => void }) {
  const [a, setA] = useState(initial);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const dirty = a.color !== initial.color || a.emoji !== initial.emoji || a.nickname !== initial.nickname;
  const save = async () => {
    try {
      const r = await api.rooms.saveAvatar({ color: a.color, emoji: a.emoji, nickname: a.nickname });
      setA(r);
      onSaved?.(r);
      setMsg({ text: "アバターを保存しました", err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };
  const name = a.nickname || a.defaultName;
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="mb-3 flex items-center gap-3">
        <AvatarPreview color={a.color} emoji={a.emoji || null} initial={name.slice(0, 1)} />
        <div>
          <div className="text-sm font-bold">アバター</div>
          <div className="text-xs text-slate-500">自習室で「{name}」と出ます</div>
        </div>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {AVATAR_COLORS.map((c) => (
          <button key={c} type="button" aria-label={`色 ${c}`} aria-pressed={a.color === c} onClick={() => setA({ ...a, color: c })} className={`h-7 w-7 rounded-full ${a.color === c ? "ring-2 ring-slate-800 ring-offset-2" : ""}`} style={{ background: c }} />
        ))}
      </div>
      <div className="mb-2 flex flex-wrap gap-1">
        {AVATAR_EMOJIS.map((e) => (
          <button key={e || "none"} type="button" aria-pressed={a.emoji === e} onClick={() => setA({ ...a, emoji: e })} className={`h-8 min-w-8 rounded-lg px-1 text-lg ${a.emoji === e ? "bg-sky-100 ring-1 ring-sky-400" : "hover:bg-slate-100"}`}>
            {e || <span className="text-xs text-slate-500">名前</span>}
          </button>
        ))}
      </div>
      <label className="block text-sm">
        <span className="text-xs text-slate-600">表示名（空なら「{a.defaultName}」）</span>
        <input value={a.nickname} maxLength={20} onChange={(e) => setA({ ...a, nickname: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
      </label>
      {msg && <p className={`mt-2 text-xs ${msg.err ? "text-red-600" : "text-emerald-700"}`}>{msg.text}</p>}
      <button type="button" disabled={!dirty} onClick={save} className="mt-2 rounded-lg bg-slate-800 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">
        アバターを保存
      </button>
    </div>
  );
}

interface Avatar {
  peer: PeerInfo;
  /** 画面に出している位置（なめらかに動かす） */
  dx: number;
  dy: number;
  /** 歩いている（足を動かす） */
  walking: boolean;
}


function StudySpace({ view, role, initialMic, onEnd }: { view: StudySpaceView; role: Role; initialMic: boolean; onEnd: (reason: string) => void }) {
  const nav = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<RealtimeSocket | null>(null);
  const meshRef = useRef<PeerMesh | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const iceRef = useRef<RTCIceServer[]>([]);
  const selfRef = useRef<string>("");
  const avatars = useRef(new Map<string, Avatar>());
  const me = useRef({ x: 0, y: 0, tx: 0, ty: 0, placed: false, path: [] as { x: number; y: number }[] });
  const keys = useRef(new Set<string>());
  const groupsRef = useRef<string[][]>([]);
  const lastSent = useRef({ at: 0, x: 0, y: 0 });
  const bubbles = useRef(new Map<string, { emoji: string; until: number }>());
  const doorAsked = useRef<string | null>(null);
  const [status, setStatus] = useState<SocketStatus>("connecting");
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [groups, setGroups] = useState<string[][]>([]);
  const [remotes, setRemotes] = useState<RemoteMedia[]>([]);
  const [mic, setMic] = useState(initialMic);
  const [quiet, setQuiet] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [closesAt, setClosesAt] = useState<string | null>(view.closesAt);
  const [maxTalkers, setMaxTalkers] = useState(view.maxTalkers);
  const [notice, setNotice] = useState<string | null>(null);
  const [panel, setPanel] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [, setTick] = useState(0);
  const doors = view.doors;

  // 接続
  useEffect(() => {
    let disposed = false;
    const socket = new RealtimeSocket();
    socketRef.current = socket;
    const offStatus = socket.onStatus(setStatus);
    const upsert = (p: PeerInfo) => {
      const cur = avatars.current.get(p.id);
      avatars.current.set(p.id, { peer: p, dx: cur?.dx ?? p.x ?? 0, dy: cur?.dy ?? p.y ?? 0, walking: false });
      if (p.id === selfRef.current && !me.current.placed && p.x !== undefined && p.y !== undefined) {
        me.current = { x: p.x, y: p.y, tx: p.x, ty: p.y, placed: true, path: [] };
      }
    };
    const syncPeers = () => setPeers([...avatars.current.values()].map((a) => a.peer));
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
        case "joined":
          selfRef.current = m.self;
          me.current.placed = false;
          avatars.current.clear();
          for (const p of m.peers) upsert(p);
          meshRef.current?.close();
          meshRef.current = new PeerMesh(m.self, iceRef.current, (to, data) => socket.send({ t: "signal", to, data }), setRemotes);
          {
            const local = localRef.current;
            if (local) for (const t of local.getAudioTracks()) meshRef.current.addTrack(t, local);
          }
          if (m.closesAt !== undefined) setClosesAt(m.closesAt);
          if (m.maxTalkers) setMaxTalkers(m.maxTalkers);
          applyGroups(m.groups ?? []);
          syncPeers();
          // 話さない・ひとことを入り直しても保つ
          return;
        case "peer-join":
          upsert(m.peer);
          syncPeers();
          return;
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
          bubbles.current.set(m.from, { emoji: m.emoji, until: Date.now() + 3000 });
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
      const [ice, local] = await Promise.all([
        api.rooms.ice().catch(() => ({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }], turn: false })),
        getLocalMedia({ audio: true, video: false }),
      ]);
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
      off();
      offStatus();
      socket.leave();
      socket.close();
      meshRef.current?.close();
      localRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 自分の状態
  useEffect(() => {
    const m = { mic, cam: false, screen: null };
    socketRef.current?.updateMedia(m);
    socketRef.current?.send({ t: "media", media: m });
  }, [mic]);
  useEffect(() => {
    const t = setTimeout(() => socketRef.current?.send({ t: "status", quiet, status: statusText }), 300);
    return () => clearTimeout(t);
  }, [quiet, statusText]);

  // キーボード
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
        keys.current.add(k);
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const doorRects = useMemo(() => doors.map((d, i) => ({ d, r: doorRect(i) })), [doors]);

  // 描く・動かす（毎フレーム）
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const self = me.current;
      if (self.placed) {
        // キーで動かす
        const k = keys.current;
        let vx = 0;
        let vy = 0;
        if (k.has("arrowleft") || k.has("a")) vx -= 1;
        if (k.has("arrowright") || k.has("d")) vx += 1;
        if (k.has("arrowup") || k.has("w")) vy -= 1;
        if (k.has("arrowdown") || k.has("s")) vy += 1;
        if (vx || vy) {
          self.path = [];
          self.tx = self.x + vx * 60;
          self.ty = self.y + vy * 60;
        } else if (self.path.length > 0) {
          // クリックした場所への道を順にたどる
          const wp = self.path[0]!;
          if (Math.hypot(wp.x - self.x, wp.y - self.y) < 3) self.path.shift();
          const next = self.path[0];
          if (next) {
            self.tx = next.x;
            self.ty = next.y;
          }
        }
        const n = stepToward(self.x, self.y, self.tx, self.ty, dt);
        if (n.x === self.x && n.y === self.y && !(vx || vy)) {
          self.tx = self.x;
          self.ty = self.y;
          self.path = [];
        }
        const selfAvatar = avatars.current.get(selfRef.current);
        if (selfAvatar) selfAvatar.walking = Math.hypot(n.x - self.x, n.y - self.y) > 0.5;
        self.x = n.x;
        self.y = n.y;
        // サーバーに位置を送る（1秒に8回まで）
        const ls = lastSent.current;
        if ((Math.abs(ls.x - self.x) > 1 || Math.abs(ls.y - self.y) > 1) && t - ls.at > 125) {
          socketRef.current?.send({ t: "move", x: Math.round(self.x), y: Math.round(self.y) });
          lastSent.current = { at: t, x: self.x, y: self.y };
        }
        // 扉に入ったら、ルームに入るか聞く
        const door = doorRects.find(({ r }) => self.x > r.x && self.x < r.x + r.w && self.y > r.y && self.y < r.y + r.h);
        if (door && doorAsked.current !== door.d.lessonId) {
          doorAsked.current = door.d.lessonId;
          setTimeout(() => {
            if (door.d.state === "open") {
              if (confirm(`「${door.d.label}」のルームに入りますか？（自習室から出ます）`)) nav(`/room/${door.d.lessonId}`);
            } else alert(`「${door.d.label}」のルームは、まだ開いていません`);
          }, 0);
        }
        if (!door) doorAsked.current = null;
      }
      // ほかの人をなめらかに動かす
      for (const a of avatars.current.values()) {
        if (a.peer.id === selfRef.current) {
          a.dx = self.x;
          a.dy = self.y;
          continue;
        }
        const tx = a.peer.x ?? a.dx;
        const ty = a.peer.y ?? a.dy;
        const mx = (tx - a.dx) * Math.min(1, dt * 10);
        const my = (ty - a.dy) * Math.min(1, dt * 10);
        a.dx += mx;
        a.dy += my;
        a.walking = Math.hypot(tx - a.dx, ty - a.dy) > 2;
      }
      draw();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doorRects]);

  const speakingIds = useSpeaking(
    useMemo(
      () => [{ id: "self", stream: localStream }, ...remotes.map((r) => ({ id: r.peerId, stream: [...r.streams.values()][0] ?? null }))],
      [localStream, remotes],
    ),
  );
  const speakingRef = useRef(speakingIds);
  speakingRef.current = speakingIds;

  const view_ = useRef({ scale: 1, ox: 0, oy: 0 });
  const draw = () => {
    const c = canvasRef.current;
    const box = boxRef.current;
    if (!c || !box) return;
    const w = box.clientWidth;
    const h = box.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    // 画面に合わせた大きさ。狭い画面は自分を中心に追いかける
    // PC は地図全体が入る大きさ。スマホは小さくなりすぎないようにして、自分を追いかける
    const scale = Math.max(Math.min(w / MAP_WIDTH, h / MAP_HEIGHT), Math.min(0.8, w / 480));
    const self = me.current;
    let ox = w / 2 - self.x * scale;
    let oy = h / 2 - self.y * scale;
    ox = MAP_WIDTH * scale <= w ? (w - MAP_WIDTH * scale) / 2 : Math.min(0, Math.max(w - MAP_WIDTH * scale, ox));
    oy = MAP_HEIGHT * scale <= h ? (h - MAP_HEIGHT * scale) / 2 : Math.min(0, Math.max(h - MAP_HEIGHT * scale, oy));
    view_.current = { scale, ox, oy };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#334155";
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
    // 床・壁・家具（動かないものは一度だけ描いたものを貼る）
    const bg = background();
    ctx.drawImage(bg.canvas, 0, 0, MAP_WIDTH, MAP_HEIGHT);
    // 扉
    doorRects.forEach(({ d, r }) => {
      const open = d.state === "open";
      // 光るマット
      ctx.fillStyle = open ? "rgba(74,222,128,0.35)" : "rgba(148,163,184,0.25)";
      roundRect(ctx, { x: r.x - 8, y: r.y + r.h - 18, w: r.w + 16, h: 26 }, 12);
      ctx.fill();
      // 扉（上が丸い）
      ctx.fillStyle = open ? "#f59e0b" : "#cbd5e1";
      ctx.beginPath();
      ctx.moveTo(r.x + 18, r.y + r.h - 8);
      ctx.lineTo(r.x + 18, r.y + 34);
      ctx.arc(r.x + r.w / 2, r.y + 34, r.w / 2 - 18, Math.PI, 0);
      ctx.lineTo(r.x + r.w - 18, r.y + r.h - 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = open ? "#b45309" : "#94a3b8";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = open ? "#fde68a" : "#e2e8f0";
      ctx.beginPath();
      ctx.arc(r.x + r.w - 32, r.y + 58, 4, 0, Math.PI * 2);
      ctx.fill();
      // 札
      ctx.font = "bold 13px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      roundRect(ctx, { x: r.x - 6, y: r.y + r.h + 10, w: r.w + 12, h: 36 }, 8);
      ctx.fill();
      ctx.fillStyle = open ? "#15803d" : "#64748b";
      ctx.fillText(open ? "🎥 入れます" : "まだ開いていません", r.x + r.w / 2, r.y + r.h + 24);
      ctx.fillStyle = "#334155";
      ctx.font = "12px sans-serif";
      ctx.fillText(d.label, r.x + r.w / 2, r.y + r.h + 40, r.w + 8);
      ctx.textAlign = "start";
    });
    if (doorRects.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "15px sans-serif";
      ctx.fillText("今日のあなたのルームが、ここに扉で出ます", 1000, 680);
    }
    // 話せる範囲
    if (self.placed) {
      ctx.strokeStyle = "rgba(14,165,233,0.35)";
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(self.x, self.y, TALK_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // 会話のグループを線でつなぐ
    ctx.strokeStyle = "rgba(16,185,129,0.6)";
    ctx.lineWidth = 4;
    for (const g of groupsRef.current) {
      const pts = g.map((id) => avatars.current.get(id)).filter((a): a is Avatar => !!a);
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) {
          ctx.beginPath();
          ctx.moveTo(pts[i].dx, pts[i].dy);
          ctx.lineTo(pts[j].dx, pts[j].dy);
          ctx.stroke();
        }
    }
    // アバター
    const now = Date.now();
    const list = [...avatars.current.values()].sort((a, b) => a.dy - b.dy);
    for (const a of list) {
      const p = a.peer;
      const isSelf = p.id === selfRef.current;
      const x = a.dx;
      const y = a.dy;
      const talking = speakingRef.current.has(isSelf ? "self" : p.id);
      if (talking) {
        ctx.fillStyle = "rgba(16,185,129,0.3)";
        ctx.beginPath();
        ctx.ellipse(x, y + 4, AVATAR_RADIUS + 12, AVATAR_RADIUS + 16, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      drawAvatar(ctx, x, y, {
        color: p.avatar?.color ?? "#64748b",
        emoji: p.avatar?.emoji || null,
        initial: p.name.slice(0, 1),
        self: isSelf,
        walking: a.walking,
        t: now,
      });
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      // 名前
      ctx.font = "bold 15px sans-serif";
      const label = `${p.name}${p.role !== "STUDENT" ? `（${ROLE_LABEL[p.role]}）` : ""}`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = "rgba(15,23,42,0.75)";
      roundRect(ctx, { x: x - tw / 2 - 6, y: y + AVATAR_RADIUS + 14, w: tw + 12, h: 22 }, 8);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(label, x, y + AVATAR_RADIUS + 25);
      // 状態（マイク・話さない・ひとこと）
      const icons = `${p.quiet ? "🤫" : ""}${!p.media.mic ? "🔇" : ""}`;
      if (icons) {
        ctx.font = "16px sans-serif";
        ctx.fillText(icons, x + AVATAR_RADIUS + 2, y - AVATAR_RADIUS - 22);
      }
      const bubble = bubbles.current.get(p.id);
      const text = bubble && bubble.until > now ? bubble.emoji : p.status;
      if (text) {
        ctx.font = bubble && bubble.until > now ? "28px sans-serif" : "14px sans-serif";
        const bw = Math.min(220, ctx.measureText(text).width) + 14;
        ctx.fillStyle = "#ffffff";
        roundRect(ctx, { x: x - bw / 2, y: y - AVATAR_RADIUS - 66, w: bw, h: 30 }, 10);
        ctx.fill();
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = "#0f172a";
        ctx.fillText(text, x, y - AVATAR_RADIUS - 51, 210);
      }
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    }
  };

  // クリック・タップした場所へ歩く
  const onPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const { scale, ox, oy } = view_.current;
    const tx = (e.clientX - r.left - ox) / scale;
    const ty = (e.clientY - r.top - oy) / scale;
    const path = findPath(me.current.x, me.current.y, tx, ty);
    me.current.path = path;
    const first = path[0];
    if (first) {
      me.current.tx = first.x;
      me.current.ty = first.y;
    }
  };

  const toggleMic = () => {
    const tracks = localRef.current?.getAudioTracks() ?? [];
    if (tracks.length === 0) {
      setNotice("マイクを使えません。ブラウザの設定で許可して、入り直してください");
      return;
    }
    tracks.forEach((t) => (t.enabled = !mic));
    setMic(!mic);
  };

  // 話している相手（同じグループ）と、距離に応じた音量
  const myGroup = groups.find((g) => g.includes(selfRef.current)) ?? [];
  const partners = myGroup.filter((id) => id !== selfRef.current).map((id) => peers.find((p) => p.id === id)).filter((p): p is PeerInfo => !!p);
  const myZone = zoneAt(me.current.x, me.current.y);
  const volumeOf = (id: string) => {
    const a = avatars.current.get(id);
    if (!a) return 1;
    const d = Math.hypot(a.dx - me.current.x, a.dy - me.current.y);
    return d < 90 ? 1 : Math.max(0.3, 1 - ((d - 90) / (TALK_RADIUS * 1.25 - 90)) * 0.7);
  };
  // 音量を時々なおす
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 500);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="flex h-[100dvh] flex-col bg-slate-900 text-white">
      {remotes.map((r) => (
        <StreamAudio key={r.peerId} stream={[...r.streams.values()][0] ?? null} volume={volumeOf(r.peerId)} />
      ))}
      <header className="flex items-center gap-2 border-b border-slate-800 px-3 py-2 text-sm">
        <span className="font-bold">自習室</span>
        {closesAt && <span className="rounded-full bg-slate-700 px-2 py-0.5 text-xs">{hhmm(closesAt)} まで</span>}
        <span className="text-xs text-slate-400">{peers.length}人</span>
        {myZone && <span className="hidden rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300 sm:inline">{myZone.name}</span>}
        <span className="ml-auto truncate text-xs text-emerald-300">
          {partners.length > 0 ? `話している: ${partners.map((p) => p.name).join("、")}` : quiet || myZone?.silent ? "話さないモード" : `近づくと話せます（${maxTalkers}人まで）`}
        </span>
        {status !== "open" && <span className="rounded-full bg-amber-600 px-2 py-0.5 text-xs">{status === "reconnecting" ? "つなぎ直しています…" : "接続中…"}</span>}
      </header>
      {notice && (
        <div className="flex items-center gap-2 bg-sky-900/80 px-3 py-1.5 text-sm">
          <span className="flex-1">{notice}</span>
          <button type="button" className="text-xs text-sky-200" onClick={() => setNotice(null)}>
            閉じる
          </button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <div ref={boxRef} className="relative min-w-0 flex-1">
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" onPointerDown={onPointer} aria-label="自習室の地図。クリック・タップした場所や矢印キーで移動します" />
          <p className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/40 px-2 py-1 text-[11px] text-white/80">クリック・タップした場所へ移動（PC は矢印キー・WASD も）</p>
        </div>
        {panel && (
          <aside className="absolute inset-y-0 right-0 z-10 w-72 max-w-[85%] overflow-y-auto bg-white p-3 text-slate-900 shadow-2xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-bold">いる人（{peers.length}人）</span>
              <button type="button" className="text-sm text-slate-500" onClick={() => setPanel(false)}>
                閉じる
              </button>
            </div>
            <ul className="space-y-1.5 text-sm">
              {peers.map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: p.avatar?.color }}>
                    {p.avatar?.emoji || p.name.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {p.name}
                      {p.id === selfRef.current && "（自分）"}
                      {p.role !== "STUDENT" && <span className="ml-1 text-xs text-slate-500">{ROLE_LABEL[p.role]}</span>}
                    </span>
                    {p.status && <span className="block truncate text-xs text-slate-500">{p.status}</span>}
                  </span>
                  {p.quiet && <span title="話さない">🤫</span>}
                  {!p.media.mic && <span title="マイク オフ">🔇</span>}
                </li>
              ))}
            </ul>
            <div className="mt-4 border-t border-slate-200 pt-3">
              <label className="block text-xs text-slate-600">
                ひとこと（頭の上に出ます）
                <input value={statusText} maxLength={40} onChange={(e) => setStatusText(e.target.value)} placeholder="例: 数学の課題中" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
              </label>
            </div>
            {doors.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-3">
                <div className="mb-1 text-xs font-bold text-slate-600">あなたのルーム</div>
                {doors.map((d) => (
                  <Link key={d.lessonId} to={`/room/${d.lessonId}`} className={`mb-1 block rounded-lg px-2 py-1.5 text-sm ${d.state === "open" ? "bg-emerald-50 text-emerald-800" : "pointer-events-none bg-slate-50 text-slate-400"}`}>
                    🚪 {d.label}
                    {d.state !== "open" && "（まだ開いていません）"}
                  </Link>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>
      <footer className="flex items-center justify-center gap-1.5 border-t border-slate-800 px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        <ControlButton on={mic} onClick={toggleMic} label={mic ? "マイク" : "ミュート中"}>
          {mic ? "🎙️" : "🔇"}
        </ControlButton>
        <ControlButton on={!quiet} onClick={() => setQuiet(!quiet)} label={quiet ? "話さない" : "話せる"}>
          {quiet ? "🤫" : "💬"}
        </ControlButton>
        <StudyReactions onPick={(e) => socketRef.current?.send({ t: "react", emoji: e })} />
        <ControlButton on={panel} onClick={() => setPanel(!panel)} label="いる人">
          👥
        </ControlButton>
        <ControlButton danger onClick={() => onEnd("自習室から出ました。おつかれさまでした")} label="出る">
          🚪
        </ControlButton>
      </footer>
    </div>
  );
}

function StudyReactions({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <ControlButton onClick={() => setOpen(!open)} label="リアクション">
        👋
      </ControlButton>
      {open && (
        <div className="absolute bottom-full left-1/2 z-20 mb-2 flex -translate-x-1/2 gap-1 rounded-xl bg-slate-800 p-1.5 shadow-lg ring-1 ring-slate-700">
          {["👋", "👍", "☕", "🔥", "🙏", "😊"].map((e) => (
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

function MicChoice() {
  const [id, setId] = useState(() => preferredDevice("audioinput") ?? "");
  return (
    <DevicePicker
      kind="audioinput"
      value={id}
      refreshKey={null}
      light
      onChange={(v) => {
        setPreferredDevice("audioinput", v || null);
        setId(v);
      }}
    />
  );
}

/** アバターの見た目の見本（自習室と同じ絵） */
function AvatarPreview({ color, emoji, initial }: { color: string; emoji: string | null; initial: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    let raf = 0;
    const dpr = window.devicePixelRatio || 1;
    c.width = 72 * dpr;
    c.height = 80 * dpr;
    const frame = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, 72, 80);
      ctx.fillStyle = "#e0f2fe";
      ctx.beginPath();
      ctx.arc(36, 40, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.setTransform(dpr * 0.95, 0, 0, dpr * 0.95, dpr * 36, dpr * 46);
      drawAvatar(ctx, 0, 0, { color, emoji, initial, self: false, walking: false, t });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [color, emoji, initial]);
  return <canvas ref={ref} className="h-20 w-[72px] shrink-0" aria-label="アバターの見本" />;
}
