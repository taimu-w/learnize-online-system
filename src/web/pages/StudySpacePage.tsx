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
import type { StudySpaceView } from "../../shared/room-types";
import type { PeerInfo, ServerMsg } from "../../shared/realtime-types";
import { DOOR_SLOTS, DOOR_WALL_ROW, TILE, doorRect, findPath, MAP_HEIGHT, MAP_WIDTH, SEATS, seatAt, stepToward, TALK_RADIUS, zoneAt, ZONES, type Dir } from "../../shared/study-map";
import { randomLook } from "../../shared/avatar-look";
import { ANCHOR_X, ANCHOR_Y, avatarSprite, SPRITE_H, SPRITE_W, walkPose } from "../room/pixel-avatar";
import { ART, backgrounds, dirOf, doorSprite, furnitureProps, T } from "../room/pixel-world";
import { AvatarEditor, AvatarFace } from "../room/AvatarParts";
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

interface Avatar {
  peer: PeerInfo;
  /** 画面に出している位置（なめらかに動かす） */
  dx: number;
  dy: number;
  /** 歩いている（足を動かす） */
  walking: boolean;
  /** 向き */
  dir: Dir;
  /** 歩いた距離（歩きのコマを決める） */
  dist: number;
}

/** 見た目が届いていない人（念のため） */
const FALLBACK_LOOK = randomLook("guest");

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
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
      avatars.current.set(p.id, { peer: p, dx: cur?.dx ?? p.x ?? 0, dy: cur?.dy ?? p.y ?? 0, walking: cur?.walking ?? false, dir: cur?.dir ?? "down", dist: cur?.dist ?? 0 });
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
        if (selfAvatar) {
          const moved = Math.hypot(n.x - self.x, n.y - self.y);
          selfAvatar.walking = moved > 0.2;
          selfAvatar.dist += moved;
          selfAvatar.dir = dirOf(n.x - self.x, n.y - self.y, selfAvatar.dir);
        }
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
        a.dist += Math.hypot(mx, my);
        if (a.walking) a.dir = dirOf(mx, my, a.dir);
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

  // 拡大（null は画面の幅に合わせる）と、小さな地図
  const zoomRef = useRef<number | null>(null);
  const [showMap, setShowMap] = useState(() => window.innerWidth >= 768);
  const showMapRef = useRef(showMap);
  showMapRef.current = showMap;
  const view_ = useRef({ k: 1, ox: 0, oy: 0, mini: null as null | { x: number; y: number; w: number; h: number } });
  const autoZoom = (w: number) => (w >= 900 ? 1.5 : w >= 600 ? 1.25 : 1);
  const zoomStep = (delta: number) => {
    const box = boxRef.current;
    if (!box) return;
    const cur = zoomRef.current ?? autoZoom(box.clientWidth);
    zoomRef.current = Math.min(3, Math.max(0.5, cur + delta));
  };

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
    const k = zoomRef.current ?? autoZoom(w);
    const self = me.current;
    // カメラは自分を追いかける（地図の外は見せない）
    const camX = MAP_WIDTH * k <= w ? MAP_WIDTH / 2 : Math.min(MAP_WIDTH - w / 2 / k, Math.max(w / 2 / k, self.x));
    const camY = MAP_HEIGHT * k <= h ? MAP_HEIGHT / 2 : Math.min(MAP_HEIGHT - h / 2 / k, Math.max(h / 2 / k, self.y - 24));
    const ox = Math.round(w / 2 - camX * k);
    const oy = Math.round(h / 2 - camY * k);
    view_.current = { k, ox, oy, mini: null };
    const sx = (x: number) => ox + x * k;
    const sy = (y: number) => oy + y * k;
    const dot = ART * k; // 1ドットの大きさ（画面）
    const now = Date.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#2a2236";
    ctx.fillRect(0, 0, w, h);
    const bgs = backgrounds();
    ctx.drawImage(bgs[Math.floor(now / 700) % 2]!, ox, oy, MAP_WIDTH * k, MAP_HEIGHT * k);

    // ルームの扉
    doorRects.forEach(({ d, r }, i) => {
      const tx = DOOR_SLOTS[i % DOOR_SLOTS.length]!;
      const open = d.state === "open";
      if (open) {
        ctx.fillStyle = `rgba(92,194,138,${0.3 + 0.15 * Math.sin(now / 300)})`;
        roundRect(ctx, sx(r.x), sy(r.y), r.w * k, r.h * k, 6 * k);
        ctx.fill();
      }
      ctx.drawImage(doorSprite(open), sx(tx * TILE), sy((DOOR_WALL_ROW - 1) * TILE), 32 * dot, 32 * dot);
    });

    // 部屋の名前
    ctx.font = `bold ${Math.round(11 + k)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const z of ZONES) {
      const x = sx(z.label.tx * TILE + TILE / 2);
      const y = sy(z.label.ty * TILE + TILE / 2);
      const tw = ctx.measureText(z.name).width + 16;
      ctx.fillStyle = "rgba(255,250,240,0.9)";
      roundRect(ctx, x - tw / 2, y - 11, tw, 22, 6);
      ctx.fill();
      ctx.strokeStyle = "#a08ab8";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#4a3d5e";
      ctx.fillText(z.name, x, y + 1);
    }
    if (doorRects.length === 0) {
      const x = sx(36 * TILE);
      const y = sy(19 * TILE);
      ctx.font = `${Math.round(10 + k)}px sans-serif`;
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      const t = "今日のあなたのルームが、ここに扉で出ます";
      const tw = ctx.measureText(t).width + 14;
      roundRect(ctx, x - tw / 2, y - 10, tw, 20, 6);
      ctx.fill();
      ctx.fillStyle = "#5b6475";
      ctx.fillText(t, x, y + 1);
    }

    // 話せる範囲と、会話のグループ
    if (self.placed) {
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(sx(self.x), sy(self.y), TALK_RADIUS * k, TALK_RADIUS * k * 0.8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = "rgba(92,194,138,0.75)";
    ctx.lineWidth = 3;
    ctx.setLineDash([2, 6]);
    for (const g of groupsRef.current) {
      const pts = g.map((id) => avatars.current.get(id)).filter((a): a is Avatar => !!a);
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) {
          ctx.beginPath();
          ctx.moveTo(sx(pts[i]!.dx), sy(pts[i]!.dy));
          ctx.lineTo(sx(pts[j]!.dx), sy(pts[j]!.dy));
          ctx.stroke();
        }
    }
    ctx.setLineDash([]);

    // 家具と人を、奥から順に重ねる
    const items: { y: number; draw: () => void }[] = [];
    for (const p of furnitureProps()) {
      const x = ox + p.x * dot;
      const y = oy + p.y * dot;
      const pw = p.canvas.width * dot;
      const ph = p.canvas.height * dot;
      if (x > w || y > h || x + pw < 0 || y + ph < 0) continue;
      items.push({ y: p.sortY, draw: () => ctx.drawImage(p.canvas, x, y, pw, ph) });
    }
    const labels: { x: number; top: number; a: Avatar; isSelf: boolean; talking: boolean }[] = [];
    for (const a of avatars.current.values()) {
      const p = a.peer;
      const isSelf = p.id === selfRef.current;
      let x = a.dx;
      let y = a.dy;
      let dir = a.dir;
      let pose = a.walking ? walkPose(a.dist) : ("stand" as const);
      let sit = false;
      const seat = a.walking ? null : seatAt(x, y);
      if (seat) {
        x = seat.x;
        y = seat.y + 6;
        dir = seat.dir;
        pose = "sit";
        sit = true;
      }
      const talking = speakingRef.current.has(isSelf ? "self" : p.id);
      const X = sx(x);
      const Y = sy(y);
      if (X < -80 || X > w + 80 || Y < -120 || Y > h + 80) continue;
      labels.push({ x: X, top: Y - (sit ? 30 : 32) * dot, a, isSelf, talking });
      items.push({
        y: seat ? seat.y : y,
        draw: () => {
          if (!sit) {
            ctx.fillStyle = "rgba(45,36,56,0.28)";
            ctx.beginPath();
            ctx.ellipse(X, Y, 8 * dot, 2.6 * dot, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          if (talking) {
            ctx.strokeStyle = "rgba(92,220,140,0.9)";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.ellipse(X, Y, 11 * dot, 4 * dot, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.drawImage(avatarSprite(p.avatar ?? FALLBACK_LOOK, dir, pose), Math.round(X - ANCHOR_X * dot), Math.round(Y - ANCHOR_Y * dot), SPRITE_W * dot, SPRITE_H * dot);
        },
      });
    }
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();

    // 名前・ひとこと・リアクション（いちばん上に）
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const l of labels) {
      const p = l.a.peer;
      const name = `${p.name}${p.role !== "STUDENT" ? `（${ROLE_LABEL[p.role]}）` : ""}`;
      const icons = `${p.quiet ? "🤫" : ""}${!p.media.mic ? "🔇" : ""}`;
      ctx.font = "bold 12px sans-serif";
      const nw = ctx.measureText(name).width;
      ctx.font = "11px sans-serif";
      const iw = icons ? ctx.measureText(icons).width + 4 : 0;
      const tw = nw + iw + (l.talking ? 14 : 0) + 12;
      const ny = l.top - 4;
      ctx.fillStyle = l.isSelf ? "rgba(14,140,210,0.92)" : "rgba(30,24,44,0.78)";
      roundRect(ctx, l.x - tw / 2, ny - 9, tw, 18, 9);
      ctx.fill();
      let cx = l.x - tw / 2 + 6;
      if (l.talking) {
        ctx.fillStyle = "#6ee7a0";
        for (let b = 0; b < 3; b++) {
          const bh = 3 + Math.abs(Math.sin(now / 120 + b * 1.3)) * 6;
          ctx.fillRect(cx + b * 3.5, ny - bh / 2, 2, bh);
        }
        cx += 14;
      }
      ctx.textAlign = "left";
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 12px sans-serif";
      ctx.fillText(name, cx, ny + 0.5);
      if (icons) {
        ctx.font = "11px sans-serif";
        ctx.fillText(icons, cx + nw + 4, ny + 0.5);
      }
      ctx.textAlign = "center";
      const bubble = bubbles.current.get(p.id);
      const live = bubble && bubble.until > now;
      const text = live ? bubble.emoji : p.status;
      if (text) {
        const pop = live ? Math.min(1, (3000 - (bubble.until - now)) / 150) : 1;
        ctx.font = live ? `${Math.round(24 * pop)}px sans-serif` : "12px sans-serif";
        const bw = Math.min(200, ctx.measureText(text).width) + 16;
        const bh = live ? 34 : 24;
        const by = ny - 14 - bh;
        ctx.fillStyle = "#ffffff";
        roundRect(ctx, l.x - bw / 2, by, bw, bh, 10);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(l.x - 5, by + bh - 1);
        ctx.lineTo(l.x + 5, by + bh - 1);
        ctx.lineTo(l.x, by + bh + 5);
        ctx.fill();
        ctx.strokeStyle = "#cfc6dc";
        ctx.lineWidth = 1;
        roundRect(ctx, l.x - bw / 2, by, bw, bh, 10);
        ctx.stroke();
        ctx.fillStyle = "#2d2438";
        ctx.fillText(text, l.x, by + bh / 2 + 1, 190);
      }
    }
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";

    // 小さな地図
    if (showMapRef.current) {
      const mw = Math.round(Math.min(220, w * 0.34));
      const mh = Math.round((mw * MAP_HEIGHT) / MAP_WIDTH);
      const mx = w - mw - 10;
      const my = h - mh - 10;
      const s = mw / MAP_WIDTH;
      ctx.fillStyle = "rgba(20,16,30,0.7)";
      roundRect(ctx, mx - 4, my - 4, mw + 8, mh + 8, 8);
      ctx.fill();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(bgs[0]!, mx, my, mw, mh);
      ctx.imageSmoothingEnabled = false;
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(mx + Math.max(0, -ox / k) * s, my + Math.max(0, -oy / k) * s, Math.min(MAP_WIDTH, w / k) * s, Math.min(MAP_HEIGHT, h / k) * s);
      doorRects.forEach(({ d, r }) => {
        ctx.fillStyle = d.state === "open" ? "#5cc28a" : "#9aa3ae";
        ctx.fillRect(mx + (r.x + r.w / 2) * s - 3, my + r.y * s - 5, 6, 5);
      });
      const mine = groupsRef.current.find((g) => g.includes(selfRef.current)) ?? [];
      for (const a of avatars.current.values()) {
        const isSelf = a.peer.id === selfRef.current;
        ctx.fillStyle = isSelf ? "#ffd84d" : mine.includes(a.peer.id) ? "#5cdc8c" : "#ffffff";
        ctx.strokeStyle = "#2d2438";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(mx + a.dx * s, my + a.dy * s, isSelf ? 4 : 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      view_.current.mini = { x: mx, y: my, w: mw, h: mh };
    }
  };

  // クリック・タップした場所へ歩く（いすをクリックすると座る。小さな地図もクリックできる）
  const onPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const cx = e.clientX - r.left;
    const cy = e.clientY - r.top;
    const { k, ox, oy, mini } = view_.current;
    let tx: number;
    let ty: number;
    if (mini && cx >= mini.x && cx <= mini.x + mini.w && cy >= mini.y && cy <= mini.y + mini.h) {
      tx = ((cx - mini.x) / mini.w) * MAP_WIDTH;
      ty = ((cy - mini.y) / mini.h) * MAP_HEIGHT;
    } else {
      tx = (cx - ox) / k;
      ty = (cy - oy) / k;
      // いすの絵（足もとより少し上）をクリックしても座れる
      let best: { x: number; y: number } | null = null;
      let bd = 20;
      for (const s of SEATS) {
        const d = Math.hypot(s.x - tx, s.y - 8 - ty);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      if (best) {
        tx = best.x;
        ty = best.y;
      }
    }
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
          <canvas
            ref={canvasRef}
            className="absolute inset-0 h-full w-full touch-none"
            onPointerDown={onPointer}
            onWheel={(e) => zoomStep(e.deltaY < 0 ? 0.25 : -0.25)}
            aria-label="自習室の地図。クリック・タップした場所や矢印キーで移動します。いすをクリックすると座ります"
          />
          <div className="absolute right-2 top-2 flex flex-col gap-1">
            <button type="button" aria-label="大きくする" onClick={() => zoomStep(0.25)} className="h-9 w-9 rounded-lg bg-slate-800/80 text-lg font-bold text-white ring-1 ring-white/10 hover:bg-slate-700">
              ＋
            </button>
            <button type="button" aria-label="小さくする" onClick={() => zoomStep(-0.25)} className="h-9 w-9 rounded-lg bg-slate-800/80 text-lg font-bold text-white ring-1 ring-white/10 hover:bg-slate-700">
              −
            </button>
            <button type="button" aria-pressed={showMap} aria-label="小さな地図" onClick={() => setShowMap(!showMap)} className={`h-9 w-9 rounded-lg text-base ring-1 ring-white/10 ${showMap ? "bg-sky-600 text-white" : "bg-slate-800/80 text-white hover:bg-slate-700"}`}>
              🗺️
            </button>
          </div>
          <p className="pointer-events-none absolute bottom-2 left-2 hidden rounded bg-black/40 px-2 py-1 text-[11px] text-white/80 sm:block">クリックした場所へ歩く・いすをクリックで座る（PC は矢印キー・WASD も）</p>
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
                  <AvatarFace look={p.avatar ?? FALLBACK_LOOK} />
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
