/**
 * 自習室の絵（床・壁・家具・飾り・アバター）。画像ファイルは使わず、キャンバスに描く。
 * 背景（動かないもの）は一度だけ描いて取っておき、毎フレームはそれを貼る
 */
import { DECOR, MAP_HEIGHT, MAP_WIDTH, OBSTACLES, SIDE_WALL, TOP_WALL, ZONES, type Decor, type Obstacle, type Rect, type Zone } from "../../shared/study-map";

type Ctx = CanvasRenderingContext2D;

export function roundRect(ctx: Ctx, r: Rect, rad: number) {
  const k = Math.min(rad, r.w / 2, r.h / 2);
  ctx.beginPath();
  ctx.moveTo(r.x + k, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, k);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, k);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, k);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, k);
  ctx.closePath();
}

function fillRound(ctx: Ctx, r: Rect, rad: number, color: string, stroke?: string, lw = 2) {
  roundRect(ctx, r, rad);
  ctx.fillStyle = color;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

/** やわらかい影 */
function shadow(ctx: Ctx, r: Rect, rad = 10) {
  ctx.save();
  ctx.fillStyle = "rgba(60,40,20,0.13)";
  roundRect(ctx, { x: r.x + 4, y: r.y + 6, w: r.w, h: r.h }, rad);
  ctx.fill();
  ctx.restore();
}

// ───────── 床 ─────────

function floor(ctx: Ctx, z: Zone) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(z.x, z.y, z.w, z.h);
  ctx.clip();
  ctx.fillStyle = z.color;
  ctx.fillRect(z.x, z.y, z.w, z.h);
  switch (z.floor) {
    case "tile": {
      ctx.strokeStyle = "rgba(120,160,190,0.18)";
      ctx.lineWidth = 2;
      for (let x = z.x; x < z.x + z.w; x += 48) line(ctx, x, z.y, x, z.y + z.h);
      for (let y = z.y; y < z.y + z.h; y += 48) line(ctx, z.x, y, z.x + z.w, y);
      break;
    }
    case "wood": {
      // 板張り（少しずつ色を変える）
      const plank = 26;
      for (let y = z.y, i = 0; y < z.y + z.h; y += plank, i++) {
        ctx.fillStyle = i % 3 === 0 ? "#f0d6b0" : i % 3 === 1 ? "#f5dfbd" : "#eed1a8";
        ctx.fillRect(z.x, y, z.w, plank - 2);
        ctx.fillStyle = "rgba(150,100,50,0.15)";
        const off = (i * 97) % 180;
        for (let x = z.x + off; x < z.x + z.w; x += 180) ctx.fillRect(x, y, 2, plank - 2);
      }
      break;
    }
    case "carpet": {
      ctx.fillStyle = "rgba(167,139,250,0.14)";
      for (let y = z.y + 10; y < z.y + z.h; y += 28)
        for (let x = z.x + ((y / 28) % 2 ? 10 : 24); x < z.x + z.w; x += 28) dot(ctx, x, y, 3);
      break;
    }
    case "garden": {
      // 石だたみ
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      for (let y = z.y + 20, i = 0; y < z.y + z.h; y += 44, i++)
        for (let x = z.x + (i % 2 ? 30 : 8); x < z.x + z.w; x += 60) {
          roundRect(ctx, { x, y, w: 40, h: 30 }, 12);
          ctx.fill();
        }
      break;
    }
    case "hall": {
      ctx.strokeStyle = "rgba(160,130,100,0.15)";
      ctx.lineWidth = 2;
      for (let x = z.x; x < z.x + z.w; x += 64) for (let y = z.y; y < z.y + z.h; y += 64) ctx.strokeRect(x, y, 64, 64);
      break;
    }
  }
  ctx.restore();
}

function line(ctx: Ctx, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function dot(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

// ───────── 家具 ─────────

const BOOK_COLORS = ["#f87171", "#60a5fa", "#fbbf24", "#34d399", "#a78bfa", "#f472b6", "#fb923c"];

function furniture(ctx: Ctx, o: Obstacle) {
  switch (o.kind) {
    case "wall":
      ctx.fillStyle = "#d9c7b0";
      ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = "#c4ad92";
      ctx.fillRect(o.x, o.y + o.h - 5, o.w, 5);
      return;
    case "desk": {
      shadow(ctx, o, 8);
      fillRound(ctx, o, 8, "#e9c58f", "#c99a5b");
      ctx.fillStyle = "#f3d6a8";
      ctx.fillRect(o.x + 6, o.y + 5, o.w - 12, 6);
      // ノートパソコンと本
      fillRound(ctx, { x: o.x + 22, y: o.y + 14, w: 36, h: 24 }, 3, "#cbd5e1", "#94a3b8", 1.5);
      fillRound(ctx, { x: o.x + 26, y: o.y + 17, w: 28, h: 15 }, 2, "#bae6fd");
      fillRound(ctx, { x: o.x + 96, y: o.y + 16, w: 28, h: 22 }, 3, "#fda4af", "#e11d48", 1);
      ctx.fillStyle = "#fff";
      ctx.fillRect(o.x + 110, o.y + 17, 1.5, 20);
      // マグカップ
      ellipse(ctx, o.x + 76, o.y + 28, 6, 6, "#fff");
      ellipse(ctx, o.x + 76, o.y + 28, 4, 4, "#a16207");
      return;
    }
    case "carrel": {
      shadow(ctx, o, 6);
      fillRound(ctx, o, 6, "#e9d5ff", "#a78bfa");
      // 仕切り
      ctx.fillStyle = "#c4b5fd";
      ctx.fillRect(o.x, o.y, o.w, 8);
      ctx.fillRect(o.x, o.y, 6, o.h);
      ctx.fillRect(o.x + o.w - 6, o.y, 6, o.h);
      // スタンドと本
      ellipse(ctx, o.x + 20, o.y + 26, 8, 8, "#fde68a");
      ellipse(ctx, o.x + 20, o.y + 26, 4, 4, "#f59e0b");
      fillRound(ctx, { x: o.x + 40, y: o.y + 18, w: 30, h: 22 }, 3, "#fff", "#cbd5e1", 1);
      return;
    }
    case "sofa":
    case "sofaV": {
      shadow(ctx, o, 18);
      fillRound(ctx, o, 18, "#fb7185", "#e11d48");
      const vertical = o.kind === "sofaV";
      // 座面のクッション
      const n = 2;
      for (let i = 0; i < n; i++) {
        const r = vertical
          ? { x: o.x + 14, y: o.y + 10 + (i * (o.h - 20)) / n, w: o.w - 22, h: (o.h - 20) / n - 4 }
          : { x: o.x + 10 + (i * (o.w - 20)) / n, y: o.y + 14, w: (o.w - 20) / n - 4, h: o.h - 22 };
        fillRound(ctx, r, 10, "#fda4af");
      }
      // ひじかけ
      ctx.fillStyle = "#f43f5e";
      if (vertical) {
        roundRect(ctx, { x: o.x, y: o.y, w: o.w, h: 12 }, 6);
        ctx.fill();
        roundRect(ctx, { x: o.x, y: o.y + o.h - 12, w: o.w, h: 12 }, 6);
        ctx.fill();
      } else {
        roundRect(ctx, { x: o.x, y: o.y, w: 12, h: o.h }, 6);
        ctx.fill();
        roundRect(ctx, { x: o.x + o.w - 12, y: o.y, w: 12, h: o.h }, 6);
        ctx.fill();
      }
      return;
    }
    case "table": {
      shadow(ctx, o, 14);
      fillRound(ctx, o, 14, "#fef3c7", "#d6a85c");
      ellipse(ctx, o.x + 30, o.y + 30, 8, 8, "#fff");
      ellipse(ctx, o.x + 30, o.y + 30, 5, 5, "#92400e");
      ellipse(ctx, o.x + 82, o.y + 36, 14, 10, "#fca5a5");
      ellipse(ctx, o.x + 82, o.y + 34, 9, 6, "#fde68a");
      return;
    }
    case "cafeTable": {
      ellipse(ctx, o.x + o.w / 2 + 4, o.y + o.h / 2 + 6, o.w / 2, o.h / 2, "rgba(60,40,20,0.13)");
      ellipse(ctx, o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, "#fff7ed");
      ctx.strokeStyle = "#d6a85c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ellipse(ctx, o.x + o.w / 2 - 8, o.y + o.h / 2, 6, 6, "#fff");
      ellipse(ctx, o.x + o.w / 2 - 8, o.y + o.h / 2, 4, 4, "#92400e");
      ellipse(ctx, o.x + o.w / 2 + 10, o.y + o.h / 2 + 4, 7, 5, "#fbcfe8");
      return;
    }
    case "counter": {
      shadow(ctx, o, 6);
      fillRound(ctx, o, 6, "#a16207", "#713f12");
      ctx.fillStyle = "#fde68a";
      ctx.fillRect(o.x + 4, o.y + 4, o.w - 8, 10);
      // コーヒーメーカーとカップ
      fillRound(ctx, { x: o.x + 16, y: o.y + 16, w: 30, h: 26 }, 4, "#334155");
      ellipse(ctx, o.x + 31, o.y + 32, 5, 5, "#f87171");
      for (let i = 0; i < 4; i++) ellipse(ctx, o.x + 80 + i * 26, o.y + 30, 7, 7, ["#fff", "#bae6fd", "#fbcfe8", "#bbf7d0"][i]!);
      return;
    }
    case "vending": {
      shadow(ctx, o, 6);
      fillRound(ctx, o, 6, "#38bdf8", "#0369a1");
      fillRound(ctx, { x: o.x + 6, y: o.y + 6, w: o.w - 12, h: 26 }, 3, "#e0f2fe");
      for (let i = 0; i < 3; i++) ellipse(ctx, o.x + 12 + i * 10, o.y + 19, 3, 6, BOOK_COLORS[i]!);
      ctx.fillStyle = "#0c4a6e";
      ctx.fillRect(o.x + 8, o.y + 38, o.w - 16, 8);
      return;
    }
    case "shelf": {
      shadow(ctx, o, 4);
      fillRound(ctx, o, 4, "#b45309", "#78350f");
      // 本の背
      const horizontal = o.w >= o.h;
      const len = horizontal ? o.w : o.h;
      for (let i = 0, p = 6; p < len - 10; i++) {
        const t = 8 + ((i * 7) % 6);
        ctx.fillStyle = BOOK_COLORS[i % BOOK_COLORS.length]!;
        if (horizontal) ctx.fillRect(o.x + p, o.y + 5, t, o.h - 10);
        else ctx.fillRect(o.x + 5, o.y + p, o.w - 10, t);
        p += t + 2;
      }
      return;
    }
    case "plant": {
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      ellipse(ctx, cx + 3, cy + 6, o.w / 2, o.h / 2.4, "rgba(60,40,20,0.15)");
      fillRound(ctx, { x: cx - 13, y: cy + 2, w: 26, h: 20 }, 5, "#fb923c", "#c2410c", 1.5);
      for (const [dx, dy, r, c] of [
        [-10, -4, 13, "#4ade80"],
        [10, -6, 13, "#22c55e"],
        [0, -16, 14, "#86efac"],
        [0, -2, 10, "#16a34a"],
      ] as const)
        ellipse(ctx, cx + dx, cy + dy, r, r, c);
      return;
    }
    case "bench": {
      shadow(ctx, o, 8);
      fillRound(ctx, o, 8, "#d6a85c", "#a16207");
      ctx.strokeStyle = "rgba(120,70,20,0.35)";
      ctx.lineWidth = 2;
      for (let y = o.y + 9; y < o.y + o.h - 4; y += 8) line(ctx, o.x + 6, y, o.x + o.w - 6, y);
      return;
    }
    case "piano": {
      shadow(ctx, o, 6);
      fillRound(ctx, o, 6, "#1e293b");
      ctx.fillStyle = "#fff";
      ctx.fillRect(o.x + 6, o.y + o.h - 18, o.w - 12, 12);
      ctx.fillStyle = "#1e293b";
      for (let x = o.x + 12; x < o.x + o.w - 10; x += 9) ctx.fillRect(x, o.y + o.h - 18, 4, 7);
      ctx.font = "16px sans-serif";
      ctx.fillText("🎵", o.x + o.w / 2 - 8, o.y + 22);
      return;
    }
    case "aquarium": {
      shadow(ctx, o, 6);
      fillRound(ctx, o, 6, "#7dd3fc", "#0284c7");
      ctx.font = "16px sans-serif";
      ctx.fillText("🐠", o.x + 14, o.y + 24);
      ctx.fillText("🐟", o.x + 60, o.y + 22);
      return;
    }
  }
}

// ───────── 飾り ─────────

function decor(ctx: Ctx, d: Decor) {
  switch (d.kind) {
    case "rug":
      fillRound(ctx, d, 40, d.color ?? "#fbcfe8");
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.setLineDash([10, 8]);
      ctx.lineWidth = 3;
      roundRect(ctx, { x: d.x + 12, y: d.y + 12, w: d.w - 24, h: d.h - 24 }, 30);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    case "chair":
    case "chairUp": {
      const up = d.kind === "chairUp";
      fillRound(ctx, { x: d.x, y: d.y + (up ? 0 : 6), w: d.w, h: d.h - 6 }, 8, "#93c5fd", "#3b82f6", 1.5);
      // 背もたれ
      fillRound(ctx, { x: d.x + 2, y: up ? d.y - 2 : d.y + d.h - 8, w: d.w - 4, h: 8 }, 4, "#60a5fa");
      return;
    }
    case "cushion":
      fillRound(ctx, d, 10, d.color ?? "#fde68a");
      return;
    case "lamp":
      ellipse(ctx, d.x + d.w / 2, d.y + d.h / 2, d.w / 2 + 6, d.h / 2 + 6, "rgba(253,224,71,0.25)");
      ellipse(ctx, d.x + d.w / 2, d.y + d.h / 2, d.w / 2, d.h / 2, "#fde047");
      return;
    case "window":
      fillRound(ctx, d, 6, "#bae6fd", "#f8fafc", 5);
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = 3;
      line(ctx, d.x + d.w / 2, d.y, d.x + d.w / 2, d.y + d.h);
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.beginPath();
      ctx.moveTo(d.x + 10, d.y + d.h - 8);
      ctx.lineTo(d.x + 26, d.y + 8);
      ctx.lineTo(d.x + 34, d.y + 8);
      ctx.lineTo(d.x + 18, d.y + d.h - 8);
      ctx.fill();
      return;
    case "clock":
      ellipse(ctx, d.x + 20, d.y + 20, 20, 20, "#fff");
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(d.x + 20, d.y + 20, 19, 0, Math.PI * 2);
      ctx.stroke();
      line(ctx, d.x + 20, d.y + 20, d.x + 20, d.y + 8);
      line(ctx, d.x + 20, d.y + 20, d.x + 29, d.y + 22);
      return;
    case "board":
      fillRound(ctx, d, 4, "#166534", "#a16207", 3);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 12px sans-serif";
      ctx.fillText(d.text ?? "", d.x + 10, d.y + 18);
      ctx.fillRect(d.x + 10, d.y + 26, 34, 2);
      ctx.fillRect(d.x + 10, d.y + 33, 26, 2);
      return;
    case "poster":
    case "sign":
      fillRound(ctx, d, 10, d.kind === "sign" ? "#ffffff" : "#ede9fe", d.kind === "sign" ? "#86efac" : "#a78bfa", 3);
      ctx.fillStyle = "#334155";
      ctx.font = `bold ${d.kind === "sign" ? 18 : 15}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(d.text ?? "", d.x + d.w / 2, d.y + d.h / 2 + 1);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
      return;
    case "flowers":
      for (let x = d.x + 10, i = 0; x < d.x + d.w; x += 22, i++) {
        ellipse(ctx, x, d.y + 18, 4, 8, "#4ade80");
        ellipse(ctx, x, d.y + 10, 7, 7, ["#f9a8d4", "#fde047", "#fca5a5", "#c4b5fd"][i % 4]!);
        ellipse(ctx, x, d.y + 10, 3, 3, "#fff");
      }
      return;
  }
}

// ───────── 背景をまとめて描く ─────────

const BG_SCALE = 1.5;
let cachedBg: HTMLCanvasElement | null = null;

/** 動かないもの（床・壁・家具・飾り・部屋の名前）を描いたキャンバス（MAP の BG_SCALE 倍） */
export function background(): { canvas: HTMLCanvasElement; scale: number } {
  if (cachedBg) return { canvas: cachedBg, scale: BG_SCALE };
  const c = document.createElement("canvas");
  c.width = MAP_WIDTH * BG_SCALE;
  c.height = MAP_HEIGHT * BG_SCALE;
  const ctx = c.getContext("2d")!;
  ctx.scale(BG_SCALE, BG_SCALE);
  // 外側の壁
  ctx.fillStyle = "#cdb89c";
  ctx.fillRect(0, 0, MAP_WIDTH, MAP_HEIGHT);
  // 上の壁（壁紙）
  ctx.fillStyle = "#fdf2e3";
  ctx.fillRect(SIDE_WALL, 0, MAP_WIDTH - SIDE_WALL * 2, TOP_WALL);
  ctx.fillStyle = "rgba(244,114,182,0.12)";
  for (let x = SIDE_WALL + 10; x < MAP_WIDTH - SIDE_WALL; x += 24) ctx.fillRect(x, 0, 10, TOP_WALL - 10);
  ctx.fillStyle = "#e2c9a6";
  ctx.fillRect(SIDE_WALL, TOP_WALL - 10, MAP_WIDTH - SIDE_WALL * 2, 10);
  for (const z of ZONES) floor(ctx, z);
  // 敷物 → 家具（奥から） → 手前の飾り
  for (const d of DECOR) if (d.kind === "rug") decor(ctx, d);
  for (const d of DECOR) if (d.kind === "chairUp" || d.kind === "window" || d.kind === "clock" || d.kind === "board") decor(ctx, d);
  for (const o of [...OBSTACLES].sort((a, b) => a.y + a.h - (b.y + b.h))) furniture(ctx, o);
  for (const d of DECOR) if (!["rug", "chairUp", "window", "clock", "board"].includes(d.kind)) decor(ctx, d);
  // 部屋の名前（札）
  for (const z of ZONES) {
    if (z.floor === "hall") continue;
    ctx.font = "bold 18px sans-serif";
    const tw = ctx.measureText(z.name).width;
    const x = z.x + 10;
    const y = z.floor === "garden" || z.silent ? z.y + 30 : z.y + 48;
    fillRound(ctx, { x, y: y - 18, w: tw + 20, h: 28 }, 14, "rgba(255,255,255,0.85)", "rgba(148,163,184,0.5)", 1.5);
    ctx.fillStyle = "#475569";
    ctx.fillText(z.name, x + 10, y + 2);
  }
  cachedBg = c;
  return { canvas: c, scale: BG_SCALE };
}

// ───────── アバター ─────────

const SKIN = "#ffe0c7";

function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt)));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

/**
 * かわいいアバター（2頭身）。足もとが (x, y + 18) あたり。
 * color: 服と髪の色、face: 絵文字（あれば顔の代わり）か、名前の1文字目（胸の名札）
 */
export const AVATAR_ART_SCALE = 1.25;

export function drawAvatar(ctx: Ctx, px: number, py: number, o: { color: string; emoji: string | null; initial: string; self: boolean; walking: boolean; t: number }) {
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(AVATAR_ART_SCALE, AVATAR_ART_SCALE);
  drawAvatarAt(ctx, 0, 0, o);
  ctx.restore();
}

function drawAvatarAt(ctx: Ctx, x: number, y: number, o: { color: string; emoji: string | null; initial: string; self: boolean; walking: boolean; t: number }) {
  const bob = o.walking ? Math.sin(o.t / 90) * 2.5 : Math.sin(o.t / 600) * 0.8;
  const step = o.walking ? Math.sin(o.t / 90) * 4 : 0;
  // 影
  ellipse(ctx, x, y + 22, 18, 6, "rgba(15,23,42,0.18)");
  if (o.self) {
    ctx.strokeStyle = "rgba(14,165,233,0.8)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(x, y + 22, 22, 8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 足
  ellipse(ctx, x - 6, y + 18 + step * 0.4, 5, 4, "#475569");
  ellipse(ctx, x + 6, y + 18 - step * 0.4, 5, 4, "#475569");
  const by = y + bob;
  // からだ（服）
  ctx.fillStyle = o.color;
  roundRect(ctx, { x: x - 13, y: by - 2, w: 26, h: 21 }, 10);
  ctx.fill();
  // 手
  ellipse(ctx, x - 14, by + 9 + step * 0.3, 4.5, 4.5, SKIN);
  ellipse(ctx, x + 14, by + 9 - step * 0.3, 4.5, 4.5, SKIN);
  // 名札（名前の1文字目）
  {
    ellipse(ctx, x, by + 9, 7, 7, "rgba(255,255,255,0.9)");
    ctx.fillStyle = shade(o.color, -60);
    ctx.font = "bold 9px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(o.initial, x, by + 9.5);
  }
  // 頭
  const hy = by - 16;
  if (o.emoji) {
    ctx.font = "30px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(o.emoji, x, hy + 1);
  } else {
    ellipse(ctx, x, hy, 17, 16, SKIN);
    // 髪
    ctx.fillStyle = shade(o.color, -70);
    ctx.beginPath();
    ctx.ellipse(x, hy - 5, 18, 13, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ellipse(ctx, x - 12, hy - 2, 6, 8, shade(o.color, -70));
    ellipse(ctx, x + 12, hy - 2, 6, 8, shade(o.color, -70));
    // 目・ほっぺ・口
    ellipse(ctx, x - 6, hy + 3, 2.4, 3, "#1e293b");
    ellipse(ctx, x + 6, hy + 3, 2.4, 3, "#1e293b");
    ellipse(ctx, x - 5.2, hy + 2, 0.9, 0.9, "#fff");
    ellipse(ctx, x + 6.8, hy + 2, 0.9, 0.9, "#fff");
    ellipse(ctx, x - 11, hy + 8, 3.5, 2.2, "rgba(251,113,133,0.55)");
    ellipse(ctx, x + 11, hy + 8, 3.5, 2.2, "rgba(251,113,133,0.55)");
    ctx.strokeStyle = "#9f1239";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, hy + 7, 3, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}
