/**
 * 自習室の中の画面: 地図（canvas）、上の帯（時間・人数・話している相手）、下のボタン、右のパネル。
 * 接続は useStudyRoom.ts、描くのは scene.ts、動きは motion.ts
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ControlButton, ReactionPicker, STUDY_REACTIONS, StreamAudio, useSpeaking } from "../room/media-ui";
import type { StudySpaceView } from "../../shared/room-types";
import type { PeerInfo } from "../../shared/realtime-types";
import { doorRect, zoneAt } from "../../shared/study-map";
import { jstHHMM } from "../../shared/time";
import { autoZoom, drawStudyScene, type SceneView } from "./scene";
import { doorAt, easeOthers, MOVE_KEYS, moveSelf, pointerTarget, talkVolume, walkTo } from "./motion";
import { useStudyRoom } from "./useStudyRoom";
import { PeoplePanel } from "./PeoplePanel";
import { MeetingPanel } from "./MeetingPanel";
import { BuildingIcon, ChatIcon, DoorIcon, MapIcon, MicIcon, MicOffIcon, QuietIcon, UsersIcon } from "../icons";

/** 位置をサーバーに送る間隔の下限（1秒に8回まで） */
const MOVE_SEND_MS = 125;
/** 拡大の範囲と、1回の変化 */
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;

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
  const [meetingPanel, setMeetingPanel] = useState(false);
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
  const sceneView = useRef<SceneView>({ k: 1, ox: 0, oy: 0, mini: null });
  const zoomStep = (delta: number) => {
    const box = boxRef.current;
    if (!box) return;
    const cur = zoomRef.current ?? autoZoom(box.clientWidth);
    zoomRef.current = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, cur + delta));
  };

  // 毎フレーム: 動かす → 位置を送る → 扉を確かめる → 描く
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const self = me.current;
      if (self.placed) {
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
      }
      easeOthers(avatars.current, selfRef.current, self, dt);
      const c = canvasRef.current;
      const box = boxRef.current;
      if (c && box) {
        const v = drawStudyScene(c, box.clientWidth, box.clientHeight, {
          zoom: zoomRef.current ?? autoZoom(box.clientWidth),
          self,
          selfId: selfRef.current,
          avatars: avatars.current,
          doorRects,
          groups: groupsRef.current,
          speaking: speakingRef.current,
          bubbles: bubbles.current,
          showMap: showMapRef.current,
        });
        if (v) sceneView.current = v;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doorRects]);

  // クリック・タップした場所へ歩く（いすをクリックすると座る。小さな地図もクリックできる）
  const onPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    walkTo(me.current, pointerTarget(e.clientX - r.left, e.clientY - r.top, sceneView.current));
  };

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
            className="absolute inset-0 h-full w-full touch-none"
            onPointerDown={onPointer}
            onWheel={(e) => zoomStep(e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)}
            aria-label="自習室の地図。クリック・タップした場所や矢印キーで移動します。いすをクリックすると座ります"
          />
          <div className="absolute right-2 top-2 flex flex-col gap-1">
            <button type="button" aria-label="大きくする" onClick={() => zoomStep(ZOOM_STEP)} className="h-9 w-9 rounded-lg bg-slate-800/80 text-lg font-bold text-white ring-1 ring-white/10 hover:bg-slate-700">
              ＋
            </button>
            <button type="button" aria-label="小さくする" onClick={() => zoomStep(-ZOOM_STEP)} className="h-9 w-9 rounded-lg bg-slate-800/80 text-lg font-bold text-white ring-1 ring-white/10 hover:bg-slate-700">
              −
            </button>
            <button type="button" aria-pressed={showMap} aria-label="小さな地図" onClick={() => setShowMap(!showMap)} className={`h-9 w-9 rounded-lg text-base ring-1 ring-white/10 ${showMap ? "bg-sky-600 text-white" : "bg-slate-800/80 text-white hover:bg-slate-700"}`}>
              <MapIcon className="mx-auto" />
            </button>
          </div>
          <p className="pointer-events-none absolute bottom-2 left-2 hidden rounded bg-black/40 px-2 py-1 text-[11px] text-white/80 sm:block">クリックした場所へ歩く・いすをクリックで座る（PC は矢印キー・WASD も）</p>
        </div>
        {panel && <PeoplePanel peers={peers} selfId={selfRef.current} doors={doors} statusText={statusText} onStatusText={setStatusText} onClose={() => setPanel(false)} />}
        {meetingPanel && <MeetingPanel minutes={view.meetingMinutes} maxPeople={view.meetingMaxPeople} onClose={() => setMeetingPanel(false)} />}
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
            setMeetingPanel(false);
          }}
          label="いる人"
        >
          <UsersIcon />
        </ControlButton>
        <ControlButton
          on={meetingPanel}
          onClick={() => {
            setMeetingPanel(!meetingPanel);
            setPanel(false);
          }}
          label="会議室"
        >
          <BuildingIcon />
        </ControlButton>
        <ControlButton danger onClick={() => onEnd("自習室から出ました。おつかれさまでした")} label="出る">
          <DoorIcon />
        </ControlButton>
      </footer>
    </div>
  );
}
