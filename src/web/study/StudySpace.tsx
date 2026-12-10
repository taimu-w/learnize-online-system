/**
 * 自習室の中の画面: 地図（canvas）、上の帯（時間・人数・話している相手）、下のボタン、右のパネル。
 * 接続は useStudyRoom.ts、描くのは scene.ts、動きは motion.ts。
 * 見る場所（2026-12-10、ユーザーの指示）: スクロール・ドラッグで見る場所を動かす。クリック（タップ）でその場所を見る（まんなかにする）、
 * ダブルクリック（ダブルタップ）でその場所へ歩く。矢印キーで歩くと、また自分を追いかける
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ControlButton, ReactionPicker, STUDY_REACTIONS, StreamAudio, useSpeaking } from "../room/media-ui";
import type { MeetingSummary, StudySpaceView } from "../../shared/room-types";
import type { PeerInfo } from "../../shared/realtime-types";
import { doorRect, SPAWN, zoneAt } from "../../shared/study-map";
import { api } from "../api";
import { usePolling } from "../usePolling";
import { jstHHMM } from "../../shared/time";
import { autoZoom, clampCam, drawStudyScene, type SceneView } from "./scene";
import { doorAt, easeOthers, meetingSlotAt, MOVE_KEYS, moveSelf, screenToMap, talkVolume, walkTarget, walkTo } from "./motion";
import { useStudyRoom } from "./useStudyRoom";
import { PeoplePanel } from "./PeoplePanel";
import { MeetingDoorPanel } from "./MeetingPanel";
import { ChatIcon, DoorIcon, LocateIcon, MapIcon, MicIcon, MicOffIcon, QuietIcon, UsersIcon } from "../icons";

/** 位置をサーバーに送る間隔の下限（1秒に8回まで） */
const MOVE_SEND_MS = 125;
/** 拡大の範囲と、1回の変化 */
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;
/** 2回目のクリック・タップをダブルクリックとみなす間（ミリ秒）と、ずれ（px） */
const DOUBLE_MS = 320;
const DOUBLE_PX = 24;
/** これより動かしたら、クリックではなくドラッグ（px） */
const DRAG_PX = 6;
/** 会議室の一覧（地図の札）を読み直す間隔 */
const MEETINGS_POLL_MS = 5_000;
/** 指で触る端末か（説明の文を変える） */
const coarsePointer = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

export function StudySpace({ view, initialMic, onEnd }: { view: StudySpaceView; initialMic: boolean; onEnd: (reason: string) => void }) {
  const nav = useNavigate();
  const room = useStudyRoom(view, initialMic, onEnd);
  const { socketRef, selfRef, avatars, me, groupsRef, bubbles, peers, groups, remotes, localStream } = room;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const keys = useRef(new Set<string>());
  const lastSent = useRef({ at: 0, x: 0, y: 0 });
  /** 入るか聞いた扉（同じ扉で何度も聞かない） */
  const doorAsked = useRef<string | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [panel, setPanel] = useState(false);
  /** 前に立っている会議室の扉（右にその会議室のパネルを出す） */
  const [meetingSlot, setMeetingSlot] = useState<number | null>(null);
  const meetingSlotRef = useRef<number | null>(null);
  const [meetings, setMeetings] = useState<MeetingSummary[]>(view.meetings ?? []);
  const meetingsRef = useRef(meetings);
  meetingsRef.current = meetings;
  const loadMeetings = useCallback(() => {
    api.rooms
      .meetings()
      .then((r) => setMeetings(r.meetings))
      .catch(() => undefined);
  }, []);
  usePolling(loadMeetings, MEETINGS_POLL_MS, true);
  const [, setTick] = useState(0);
  const doors = view.doors;
  const doorRects = useMemo(() => doors.map((d, i) => ({ d, r: doorRect(i) })), [doors]);

  // 話さない・ひとことを知らせる（打っているあいだは少し待つ）
  useEffect(() => {
    const t = setTimeout(() => socketRef.current?.send({ t: "status", quiet, status: statusText }), 300);
    return () => clearTimeout(t);
  }, [quiet, statusText, socketRef]);

  // キーボード（入力欄で打っているときは動かさない）
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      if (MOVE_KEYS.includes(k)) {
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
  const sceneView = useRef<SceneView>({ k: 1, ox: 0, oy: 0, cx: SPAWN.x, cy: SPAWN.y, mini: null });
  /** 見る場所のまんなか（地図の座標）と、なめらかに動かす先 */
  const cam = useRef({ x: SPAWN.x, y: SPAWN.y });
  const camGoal = useRef<{ x: number; y: number } | null>(null);
  /** 自分を追いかけるか（スクロール・クリックでやめ、矢印キー・「自分の場所」でまた追いかける） */
  const follow = useRef(true);
  const [following, setFollowing] = useState(true);
  const setFollow = (v: boolean) => {
    follow.current = v;
    setFollowing(v);
    if (!v) camGoal.current = null;
  };
  const curZoom = () => zoomRef.current ?? autoZoom(boxRef.current?.clientWidth ?? 800);
  /** 拡大・縮小する。(px, py)（画面の中の px）の下の場所が動かないようにする（省くと画面のまんなか） */
  const zoomTo = (next: number, px?: number, py?: number) => {
    const box = boxRef.current;
    if (!box) return;
    const k0 = curZoom();
    const k1 = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
    zoomRef.current = k1;
    if (px === undefined || py === undefined || follow.current) return;
    const v = sceneView.current;
    const mx = v.cx + (px - box.clientWidth / 2) / k0;
    const my = v.cy + (py - box.clientHeight / 2) / k0;
    cam.current = { x: mx - (px - box.clientWidth / 2) / k1, y: my - (py - box.clientHeight / 2) / k1 };
    camGoal.current = null;
  };
  const zoomStep = (delta: number) => zoomTo(curZoom() + delta);
  /** 見る場所を (dx, dy)（画面の px）だけずらす */
  const panBy = (dx: number, dy: number) => {
    if (follow.current) setFollow(false);
    camGoal.current = null;
    const k = curZoom();
    const v = sceneView.current;
    cam.current = { x: v.cx + dx / k, y: v.cy + dy / k };
  };

  // 毎フレーム: 動かす → 位置を送る → 扉を確かめる → 描く
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let placed = false;
    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const self = me.current;
      if (self.placed) {
        // 入ったときは自分の場所を見る
        if (!placed) {
          placed = true;
          cam.current = { x: self.x, y: self.y - 24 };
        }
        if (keys.current.size > 0 && !follow.current) setFollow(true);
        moveSelf(self, keys.current, dt, avatars.current.get(selfRef.current));
        const ls = lastSent.current;
        if ((Math.abs(ls.x - self.x) > 1 || Math.abs(ls.y - self.y) > 1) && t - ls.at > MOVE_SEND_MS) {
          socketRef.current?.send({ t: "move", x: Math.round(self.x), y: Math.round(self.y) });
          lastSent.current = { at: t, x: self.x, y: self.y };
        }
        // 扉に入ったら、ルームに入るか聞く
        const door = doorAt(doorRects, self.x, self.y);
        if (door && doorAsked.current !== door.d.lessonId) {
          doorAsked.current = door.d.lessonId;
          setTimeout(() => {
            if (door.d.state === "open") {
              if (confirm(`「${door.d.label}」のルームに入りますか？（自習室から出ます）`)) nav(`/room/${door.d.lessonId}`);
            } else alert(`「${door.d.label}」のルームは、まだ開いていません`);
          }, 0);
        }
        if (!door) doorAsked.current = null;
        // 会議室の扉の前に立ったら、その会議室のパネルを出す（離れたら閉じる）
        const slot = meetingSlotAt(self.x, self.y);
        if (slot !== meetingSlotRef.current) {
          meetingSlotRef.current = slot;
          setMeetingSlot(slot);
          if (slot) setPanel(false);
        }
        if (follow.current) camGoal.current = { x: self.x, y: self.y - 24 };
      }
      easeOthers(avatars.current, selfRef.current, self, dt);
      const c = canvasRef.current;
      const box = boxRef.current;
      if (c && box) {
        const zoom = zoomRef.current ?? autoZoom(box.clientWidth);
        // 見る場所を、動かす先へなめらかに近づける
        const goal = camGoal.current;
        if (goal) {
          const g = clampCam(goal.x, goal.y, box.clientWidth, box.clientHeight, zoom);
          const a = Math.min(1, dt * 7);
          cam.current = { x: cam.current.x + (g.x - cam.current.x) * a, y: cam.current.y + (g.y - cam.current.y) * a };
          if (!follow.current && Math.hypot(g.x - cam.current.x, g.y - cam.current.y) < 0.5) camGoal.current = null;
        }
        const v = drawStudyScene(c, box.clientWidth, box.clientHeight, {
          zoom,
          cam: cam.current,
          meetings: meetingsRef.current,
          self,
          selfId: selfRef.current,
          avatars: avatars.current,
          doorRects,
          groups: groupsRef.current,
          speaking: speakingRef.current,
          bubbles: bubbles.current,
          showMap: showMapRef.current,
        });
        if (v) {
          sceneView.current = v;
          cam.current = { x: v.cx, y: v.cy };
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doorRects]);

  // ポインター（マウス・指）: ドラッグで見る場所を動かす、2本指で拡大、クリックで見る、ダブルクリックで歩く
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ sx: number; sy: number; lx: number; ly: number; moved: boolean; pinch: { d: number; k: number } | null } | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number; timer: number } | null>(null);
  const localPos = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinchDist = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onTap = (x: number, y: number) => {
    const now = performance.now();
    const prev = lastTap.current;
    if (prev && now - prev.t < DOUBLE_MS && Math.hypot(prev.x - x, prev.y - y) < DOUBLE_PX) {
      // ダブルクリック: その場所へ歩く（いすなら座る）
      clearTimeout(prev.timer);
      lastTap.current = null;
      walkTo(me.current, walkTarget(screenToMap(prev.x, prev.y, sceneView.current)));
      return;
    }
    if (prev) clearTimeout(prev.timer);
    // 1回のクリック: 少し待って、ダブルクリックでなければ、その場所を画面のまんなかにする
    const target = screenToMap(x, y, sceneView.current);
    const timer = window.setTimeout(() => {
      lastTap.current = null;
      setFollow(false);
      camGoal.current = target;
    }, DOUBLE_MS);
    lastTap.current = { t: now, x, y, timer };
  };
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = localPos(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 1) gesture.current = { sx: p.x, sy: p.y, lx: p.x, ly: p.y, moved: false, pinch: null };
    else if (gesture.current && pointers.current.size === 2) {
      gesture.current.moved = true;
      gesture.current.pinch = { d: pinchDist(), k: curZoom() };
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = localPos(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    if (pointers.current.size >= 2 && g.pinch) {
      const d = pinchDist();
      if (g.pinch.d > 0) {
        const [a, b] = [...pointers.current.values()];
        zoomTo(g.pinch.k * (d / g.pinch.d), (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      }
      return;
    }
    if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) > DRAG_PX) g.moved = true;
    if (g.moved) panBy(g.lx - p.x, g.ly - p.y);
    g.lx = p.x;
    g.ly = p.y;
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) {
      // 2本指の片方を離した: 残った指でドラッグを続ける
      const [rest] = [...pointers.current.values()];
      if (g && rest) {
        g.lx = rest.x;
        g.ly = rest.y;
        g.pinch = null;
      }
      return;
    }
    gesture.current = null;
    if (g && !g.moved && e.type === "pointerup") onTap(g.sx, g.sy);
  };

  // ホイール: 見る場所を動かす（Ctrl＋ホイール・トラックパッドのピンチは拡大）。止めるため passive にしない
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = localPos(e);
      if (e.ctrlKey || e.metaKey) {
        zoomTo(curZoom() * Math.exp(-e.deltaY * 0.01), p.x, p.y);
        return;
      }
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? c.clientHeight : 1;
      let dx = e.deltaX * unit;
      let dy = e.deltaY * unit;
      if (e.shiftKey && !dx) {
        dx = dy;
        dy = 0;
      }
      panBy(dx, dy);
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => clearTimeout(lastTap.current?.timer), []);

  // 話している相手（同じグループ）と、距離に応じた音量
  const myGroup = groups.find((g) => g.includes(selfRef.current)) ?? [];
  const partners = myGroup
    .filter((id) => id !== selfRef.current)
    .map((id) => peers.find((p) => p.id === id))
    .filter((p): p is PeerInfo => !!p);
  const myZone = zoneAt(me.current.x, me.current.y);
  const volumeOf = (id: string) => {
    const a = avatars.current.get(id);
    return a ? talkVolume(Math.hypot(a.dx - me.current.x, a.dy - me.current.y)) : 1;
  };
  // 音量と上の帯（いる部屋）を時々なおす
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
        {room.closesAt && <span className="rounded-full bg-slate-700 px-2 py-0.5 text-xs">{jstHHMM(room.closesAt)} まで</span>}
        <span className="text-xs text-slate-400">{peers.length}人</span>
        {myZone && <span className="hidden rounded-full bg-slate-800 px-2 py-0.5 text-xs text-slate-300 sm:inline">{myZone.name}</span>}
        <span className="ml-auto truncate text-xs text-emerald-300">
          {partners.length > 0 ? `話している: ${partners.map((p) => p.name).join("、")}` : quiet || myZone?.silent ? "話さないモード" : `近づくと話せます（${room.maxTalkers}人まで）`}
        </span>
        {room.status !== "open" && <span className="rounded-full bg-amber-600 px-2 py-0.5 text-xs">{room.status === "reconnecting" ? "つなぎ直しています…" : "接続中…"}</span>}
      </header>
      {room.notice && (
        <div className="flex items-center gap-2 bg-sky-900/80 px-3 py-1.5 text-sm">
          <span className="flex-1">{room.notice}</span>
          <button type="button" className="text-xs text-sky-200" onClick={() => room.setNotice(null)}>
            閉じる
          </button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <div ref={boxRef} className="relative min-w-0 flex-1">
          <canvas
            ref={canvasRef}
            className="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            aria-label="自習室の地図。ダブルクリック（ダブルタップ）した場所へ歩きます。クリックでその場所を見て、スクロール・ドラッグで見る場所を動かします。矢印キーでも歩けます"
          />
          <div className="absolute right-2 top-2 flex flex-col gap-1">
            <button type="button" aria-label="大きくする" onClick={() => zoomStep(ZOOM_STEP)} className="h-9 w-9 rounded-lg bg-slate-800/80 text-lg font-bold text-white ring-1 ring-white/10 hover:bg-slate-700">
              ＋
            </button>
            <button type="button" aria-label="小さくする" onClick={() => zoomStep(-ZOOM_STEP)} className="h-9 w-9 rounded-lg bg-slate-800/80 text-lg font-bold text-white ring-1 ring-white/10 hover:bg-slate-700">
              −
            </button>
            <button type="button" aria-pressed={following} aria-label="自分の場所を見る" title="自分の場所を見る" onClick={() => setFollow(true)} className={`h-9 w-9 rounded-lg text-base ring-1 ring-white/10 ${following ? "bg-sky-600 text-white" : "bg-slate-800/80 text-white hover:bg-slate-700"}`}>
              <LocateIcon className="mx-auto" />
            </button>
            <button type="button" aria-pressed={showMap} aria-label="小さな地図" onClick={() => setShowMap(!showMap)} className={`h-9 w-9 rounded-lg text-base ring-1 ring-white/10 ${showMap ? "bg-sky-600 text-white" : "bg-slate-800/80 text-white hover:bg-slate-700"}`}>
              <MapIcon className="mx-auto" />
            </button>
          </div>
          <p className="pointer-events-none absolute bottom-2 left-2 max-w-[60%] rounded bg-black/40 px-2 py-1 text-[11px] text-white/80">
            {coarsePointer()
              ? "ダブルタップでそこへ歩く・タップでそこを見る・ドラッグで見る場所を動かす・2本指で拡大"
              : "ダブルクリックでそこへ歩く（いすなら座る）・クリックでそこを見る・スクロールやドラッグで見る場所を動かす・矢印キー／WASD でも歩ける"}
          </p>
        </div>
        {panel && <PeoplePanel peers={peers} selfId={selfRef.current} doors={doors} statusText={statusText} onStatusText={setStatusText} onClose={() => setPanel(false)} />}
        {meetingSlot && (
          <MeetingDoorPanel
            key={meetingSlot}
            slot={meetingSlot}
            meeting={meetings.find((m) => m.slot === meetingSlot)}
            minutes={view.meetingMinutes}
            maxPeople={view.meetingMaxPeople}
            onClose={() => setMeetingSlot(null)}
            onChanged={loadMeetings}
          />
        )}
      </div>
      <footer className="flex items-center justify-center gap-1.5 border-t border-slate-800 px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        <ControlButton on={room.mic} onClick={room.toggleMic} label={room.mic ? "マイク" : "ミュート中"}>
          {room.mic ? <MicIcon /> : <MicOffIcon />}
        </ControlButton>
        <ControlButton on={!quiet} onClick={() => setQuiet(!quiet)} label={quiet ? "話さない" : "話せる"}>
          {quiet ? <QuietIcon /> : <ChatIcon />}
        </ControlButton>
        <ReactionPicker options={STUDY_REACTIONS} emoji onPick={(e) => socketRef.current?.send({ t: "react", emoji: e })} />
        <ControlButton
          on={panel}
          onClick={() => {
            setPanel(!panel);
            setMeetingSlot(null);
          }}
          label="いる人"
        >
          <UsersIcon />
        </ControlButton>
        <ControlButton danger onClick={() => onEnd("自習室から出ました。おつかれさまでした")} label="出る">
          <DoorIcon />
        </ControlButton>
      </footer>
    </div>
  );
}
