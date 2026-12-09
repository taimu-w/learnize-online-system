/**
 * アバター（ドット絵のキャラクター）の見本と、見た目を選ぶ画面
 */
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import {
  ACCESSORIES,
  BOTTOMS,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFIT_COLORS,
  OUTFITS,
  randomLook,
  SKIN_TONES,
  type AvatarLook,
} from "../../shared/avatar-look";
import type { AvatarDto } from "../../shared/room-types";
import type { Dir } from "../../shared/study-map";
import { avatarSprite, SPRITE_H, SPRITE_W, walkPose, type Pose } from "./pixel-avatar";
import { ShuffleIcon } from "../icons";

/** 見た目だけを取り出す */
export const lookOf = (a: AvatarLook): AvatarLook => ({
  color: a.color,
  skin: a.skin,
  hair: a.hair,
  hairColor: a.hairColor,
  outfit: a.outfit,
  bottom: a.bottom,
  accessory: a.accessory,
});

/** ドット絵のキャラクター1枚。crop でドットの範囲を切り出す（顔だけなど） */
export function SpriteCanvas({ look, dir = "down", pose = "stand", scale = 3, crop, className }: { look: AvatarLook; dir?: Dir; pose?: Pose; scale?: number; crop?: [number, number, number, number]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [cx, cy, cw, ch] = crop ?? [0, 0, SPRITE_W, SPRITE_H];
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(cw * scale * dpr);
    c.height = Math.round(ch * scale * dpr);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(avatarSprite(look, dir, pose), cx, cy, cw, ch, 0, 0, c.width, c.height);
  }, [look, dir, pose, scale, cx, cy, cw, ch]);
  return <canvas ref={ref} className={className} style={{ width: cw * scale, height: ch * scale, imageRendering: "pixelated" }} aria-hidden />;
}

/** 顔のあたり（一覧に出す小さな顔） */
export function AvatarFace({ look, size = 28 }: { look: AvatarLook; size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-end justify-center overflow-hidden rounded-full bg-sky-100" style={{ width: size, height: size }}>
      <SpriteCanvas look={look} crop={[3, 0, 18, 18]} scale={size / 18} />
    </span>
  );
}

/** くるくる回って歩く見本 */
function AnimatedPreview({ look }: { look: AvatarLook }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const W = 112;
    const H = 132;
    c.width = W * dpr;
    c.height = H * dpr;
    let raf = 0;
    const dirs: Dir[] = ["down", "left", "up", "right"];
    const frame = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, W, H);
      // 床のタイル
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          ctx.fillStyle = (x + y) % 2 ? "#eec58f" : "#ebbf86";
          ctx.fillRect(8 + x * 24, 84 + y * 10, 24, 10);
        }
      ctx.fillStyle = "rgba(45,36,56,0.25)";
      ctx.beginPath();
      ctx.ellipse(56, 118, 18, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      const dir = dirs[Math.floor(t / 1600) % 4]!;
      const pose = walkPose(t / 12);
      ctx.drawImage(avatarSprite(look, dir, pose), 56 - 12 * 4, 120 - 32 * 4, SPRITE_W * 4, SPRITE_H * 4);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [look]);
  return <canvas ref={ref} style={{ width: 112, height: 132, imageRendering: "pixelated" }} className="shrink-0 rounded-2xl bg-gradient-to-b from-sky-100 to-sky-50" aria-label="アバターの見本" />;
}

function Swatches({ colors, value, onPick, label }: { colors: readonly string[]; value: string; onPick: (c: string) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`${label} ${c}`}
          aria-pressed={value === c}
          onClick={() => onPick(c)}
          className={`h-7 w-7 rounded-full ring-1 ring-black/10 ${value === c ? "ring-2 ring-slate-800 ring-offset-2" : ""}`}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

function OptionGrid<T extends string>({ items, value, onPick, render }: { items: readonly { id: T; label: string }[]; value: T; onPick: (id: T) => void; render: (id: T) => React.ReactNode }) {
  return (
    <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          aria-pressed={value === it.id}
          onClick={() => onPick(it.id)}
          className={`flex flex-col items-center rounded-xl px-1 pb-1 pt-1.5 text-[10px] leading-tight ${value === it.id ? "bg-sky-100 ring-2 ring-sky-500" : "bg-slate-50 ring-1 ring-slate-200 hover:bg-slate-100"}`}
        >
          {render(it.id)}
          <span className="mt-0.5 text-slate-700">{it.label}</span>
        </button>
      ))}
    </div>
  );
}

const TABS = [
  { id: "hair", label: "髪" },
  { id: "face", label: "肌・小物" },
  { id: "clothes", label: "服" },
] as const;

/** 見た目を選んで保存する */
export function AvatarEditor({ initial, onSaved }: { initial: AvatarDto; onSaved?: (a: AvatarDto) => void }) {
  const [a, setA] = useState(initial);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("hair");
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const dirty = JSON.stringify({ ...lookOf(a), n: a.nickname }) !== JSON.stringify({ ...lookOf(initial), n: initial.nickname });
  const look = lookOf(a);
  const set = (p: Partial<AvatarLook>) => setA({ ...a, ...p });
  const save = async () => {
    try {
      const r = await api.rooms.saveAvatar({ ...look, nickname: a.nickname });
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
        <AnimatedPreview look={look} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold">アバター</div>
          <div className="mb-2 text-xs text-slate-500">自習室で「{name}」と出ます</div>
          <button type="button" onClick={() => setA({ ...a, ...randomLook() })} className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-200">
            <ShuffleIcon /> おまかせ
          </button>
        </div>
      </div>
      <div className="mb-3 flex gap-1 rounded-xl bg-slate-100 p-1">
        {TABS.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`flex-1 rounded-lg py-1.5 text-sm font-semibold ${tab === t.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "hair" && (
        <div className="space-y-3">
          <OptionGrid items={HAIR_STYLES} value={a.hair} onPick={(hair) => set({ hair })} render={(hair) => <SpriteCanvas look={{ ...look, hair, accessory: "none" }} crop={[1, 0, 22, 20]} scale={2} />} />
          <Swatches label="髪の色" colors={HAIR_COLORS} value={a.hairColor} onPick={(hairColor) => set({ hairColor })} />
        </div>
      )}
      {tab === "face" && (
        <div className="space-y-3">
          <Swatches label="肌の色" colors={SKIN_TONES} value={SKIN_TONES[a.skin] ?? ""} onPick={(c) => set({ skin: SKIN_TONES.indexOf(c as (typeof SKIN_TONES)[number]) })} />
          <OptionGrid items={ACCESSORIES} value={a.accessory} onPick={(accessory) => set({ accessory })} render={(accessory) => <SpriteCanvas look={{ ...look, accessory }} crop={[1, 0, 22, 20]} scale={2} />} />
        </div>
      )}
      {tab === "clothes" && (
        <div className="space-y-3">
          <OptionGrid items={OUTFITS} value={a.outfit} onPick={(outfit) => set({ outfit })} render={(outfit) => <SpriteCanvas look={{ ...look, outfit }} crop={[2, 14, 20, 20]} scale={2} />} />
          <Swatches label="服の色" colors={OUTFIT_COLORS} value={a.color} onPick={(color) => set({ color })} />
          <OptionGrid items={BOTTOMS} value={a.bottom} onPick={(bottom) => set({ bottom })} render={(bottom) => <SpriteCanvas look={{ ...look, bottom }} crop={[2, 14, 20, 20]} scale={2} />} />
        </div>
      )}
      <label className="mt-3 block text-sm">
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
