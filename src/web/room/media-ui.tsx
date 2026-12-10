/** ルーム・自習室で共通の小さな部品（ビデオの枠、音声、ボタン） */
import { useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { ROLE_LABEL, type Role } from "../../shared/roles";
import { listDevices, type DeviceKind } from "../rtc/mesh";
import { MicOffIcon, SmileIcon } from "../icons";

/** MediaStream を流す video（自分の映像は muted で左右反転） */
export function StreamVideo({ stream, muted = true, mirror = false, className = "", contain = false }: { stream: MediaStream | null; muted?: boolean; mirror?: boolean; className?: string; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    if (stream) v.play().catch(() => {});
  }, [stream]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={`${contain ? "object-contain" : "object-cover"} ${mirror ? "-scale-x-100" : ""} ${className}`}
    />
  );
}

/** 相手の音声（映像を出していなくても鳴らす） */
export function StreamAudio({ stream, volume = 1 }: { stream: MediaStream | null; volume?: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    if (a.srcObject !== stream) a.srcObject = stream;
    if (stream) a.play().catch(() => {});
  }, [stream]);
  useEffect(() => {
    if (ref.current) ref.current.volume = Math.max(0, Math.min(1, volume));
  }, [volume]);
  return <audio ref={ref} autoPlay playsInline />;
}

export function Initial({ name, color = "#475569", size = "text-2xl" }: { name: string; color?: string; size?: string }) {
  return (
    <span className={`flex h-full w-full items-center justify-center font-bold text-white ${size}`} style={{ background: color }}>
      {name.slice(0, 1) || "?"}
    </span>
  );
}

export function VideoTile({
  stream,
  name,
  role,
  cam,
  mic,
  self,
  speaking,
  state,
  className = "",
}: {
  stream: MediaStream | null;
  name: string;
  role: Role;
  cam: boolean;
  mic: boolean;
  self?: boolean;
  speaking?: boolean;
  state?: RTCPeerConnectionState;
  className?: string;
}) {
  const hasVideo = !!stream && stream.getVideoTracks().some((t) => t.readyState === "live") && cam;
  const connecting = !self && state && state !== "connected";
  return (
    <div className={`relative overflow-hidden rounded-xl bg-slate-800 ${speaking ? "ring-2 ring-emerald-400" : "ring-1 ring-slate-700"} ${className}`}>
      {hasVideo ? <StreamVideo stream={stream} mirror={self} className="h-full w-full" /> : <Initial name={name} color={role === "TEACHER" ? "#0369a1" : role === "ADMIN" ? "#7c3aed" : "#0f766e"} />}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1 pt-4 text-xs text-white">
        <span className="rounded bg-white/20 px-1">{ROLE_LABEL[role]}</span>
        <span className="truncate">{self ? `${name}（自分）` : name}</span>
        {!mic && <MicOffIcon className="shrink-0 text-sm text-red-300" aria-label="マイクが切れています" role="img" />}
      </div>
      {connecting && (
        <div className="absolute inset-x-0 top-0 bg-amber-500/90 px-2 py-0.5 text-center text-[11px] font-semibold text-white">
          {state === "failed" ? "つながりません（つなぎ直しています）" : state === "disconnected" ? "通信が途切れています…" : "つないでいます…"}
        </div>
      )}
    </div>
  );
}

export function ControlButton({ on, onClick, label, children, danger, disabled, badge }: { on?: boolean; onClick: () => void; label: string; children: ReactNode; danger?: boolean; disabled?: boolean; badge?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={on}
      className={`relative flex min-w-14 flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] font-semibold disabled:opacity-40 ${
        danger ? "bg-red-600 text-white hover:bg-red-700" : on === false ? "bg-slate-600 text-white hover:bg-slate-500" : on ? "bg-sky-600 text-white hover:bg-sky-500" : "bg-slate-700 text-white hover:bg-slate-600"
      }`}
    >
      <span className="flex text-lg leading-none">{children}</span>
      <span className="whitespace-nowrap">{label}</span>
      {!!badge && <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] leading-4 text-white">{badge > 99 ? "99+" : badge}</span>}
    </button>
  );
}

/** マイクの音量を見て「話している」を出す（相手の枠を光らせる） */
export function useSpeaking(streams: { id: string; stream: MediaStream | null }[]): Set<string> {
  const ref = useRef(new Set<string>());
  const [, force] = useStateTick();
  useEffect(() => {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const meters = streams
      .filter((s) => s.stream && s.stream.getAudioTracks().length > 0)
      .map((s) => {
        const src = ctx.createMediaStreamSource(s.stream!);
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        src.connect(an);
        return { id: s.id, an, buf: new Uint8Array(an.fftSize) };
      });
    const timer = window.setInterval(() => {
      const next = new Set<string>();
      for (const m of meters) {
        m.an.getByteTimeDomainData(m.buf);
        let sum = 0;
        for (const v of m.buf) sum += (v - 128) ** 2;
        if (Math.sqrt(sum / m.buf.length) > 6) next.add(m.id);
      }
      const prev = ref.current;
      if (next.size !== prev.size || [...next].some((x) => !prev.has(x))) {
        ref.current = next;
        force();
      }
    }, 200);
    return () => {
      clearInterval(timer);
      ctx.close().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streams.map((s) => `${s.id}:${s.stream?.id ?? ""}:${s.stream?.getAudioTracks().length ?? 0}`).join("|")]);
  return ref.current;
}

function useStateTick(): [number, () => void] {
  const [n, inc] = useReducer((x: number) => x + 1, 0);
  return [n, inc];
}

/** マイクの音の大きさ（入る前の確認用） */
export function MicMeter({ stream }: { stream: MediaStream | null }) {
  const [level, setLevel] = useState(0);
  const trackId = stream?.getAudioTracks()[0]?.id ?? "";
  useEffect(() => {
    if (!stream || !trackId) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const timer = window.setInterval(() => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += (v - 128) ** 2;
      setLevel(Math.min(1, Math.sqrt(sum / buf.length) / 40));
    }, 100);
    return () => {
      clearInterval(timer);
      ctx.close().catch(() => {});
    };
  }, [stream, trackId]);
  if (!trackId) return null;
  return (
    <div className="flex items-center gap-2 text-xs text-slate-400" aria-label="マイクの音の大きさ">
      <span className="w-14 shrink-0">音量</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-700">
        <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-100" style={{ width: `${Math.round(level * 100)}%` }} />
      </div>
    </div>
  );
}

/** カメラ・マイクが2つ以上あるときだけ、選ぶ欄を出す */
export function DevicePicker({ kind, value, refreshKey, onChange, light = false }: { kind: DeviceKind; value: string; refreshKey: unknown; onChange: (id: string) => void; light?: boolean }) {
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    let cancelled = false;
    const load = () => listDevices(kind).then((d) => !cancelled && setDevices(d)).catch(() => undefined);
    load();
    navigator.mediaDevices?.addEventListener?.("devicechange", load);
    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.("devicechange", load);
    };
  }, [kind, refreshKey]);
  if (devices.length < 2) return null;
  return (
    <label className={`flex items-center gap-2 text-sm ${light ? "text-slate-700" : "text-slate-300"}`}>
      <span className="w-14 shrink-0">{kind === "videoinput" ? "カメラ" : "マイク"}</span>
      <select className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 ${light ? "border border-slate-300 bg-white text-slate-800" : "bg-slate-800 text-slate-100"}`} value={devices.some((d) => d.id === value) ? value : ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">いつもの（自動）</option>
        {devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** リアクションの1つ（value を送り、label を押すボタンの説明に出す） */
export interface ReactionOption {
  value: string;
  label: string;
}

/** リフレクションのルーム・会議室で使うリアクション（絵文字。2026-12-10 ユーザーの指示） */
export const LESSON_REACTIONS: ReactionOption[] = [
  { value: "👍", label: "いいね" },
  { value: "👏", label: "拍手" },
  { value: "🙋", label: "質問です" },
  { value: "🙆", label: "わかった" },
  { value: "💡", label: "なるほど" },
  { value: "🔁", label: "もう一度" },
  { value: "😊", label: "にっこり" },
  { value: "🙏", label: "ありがとう" },
  { value: "🎉", label: "やった" },
];
/** 自習室（アバターの空間）で使うリアクション。頭の上に絵文字で出す（2026-12-10 ユーザーの指示） */
export const STUDY_REACTIONS: ReactionOption[] = [
  { value: "👋", label: "こんにちは" },
  { value: "👍", label: "いいね" },
  { value: "👏", label: "拍手" },
  { value: "😊", label: "にっこり" },
  { value: "🎉", label: "やった" },
  { value: "💪", label: "がんばろう" },
  { value: "🙏", label: "ありがとう" },
  { value: "☕", label: "休憩中" },
  { value: "💡", label: "ひらめいた" },
];

/** リアクションのボタン。押すと一覧が上に開き、選ぶと閉じる。emoji なら絵文字を大きく並べる */
export function ReactionPicker({ options, emoji = false, onPick }: { options: ReactionOption[]; emoji?: boolean; onPick: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <ControlButton onClick={() => setOpen(!open)} label="リアクション">
        <SmileIcon />
      </ControlButton>
      {open && (
        <div
          className={`absolute bottom-full left-1/2 z-20 mb-2 grid w-max -translate-x-1/2 gap-1 rounded-xl bg-slate-800 p-1.5 shadow-lg ring-1 ring-slate-700 ${emoji ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3"}`}
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              title={o.label}
              aria-label={o.label}
              className={
                emoji
                  ? "flex flex-col items-center rounded-lg px-2 py-1 text-white hover:bg-slate-700"
                  : "whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700"
              }
              onClick={() => {
                onPick(o.value);
                setOpen(false);
              }}
            >
              {emoji ? (
                <>
                  <span className="text-2xl leading-tight">{o.value}</span>
                  <span className="text-[10px] text-slate-300">{o.label}</span>
                </>
              ) : (
                o.label
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
