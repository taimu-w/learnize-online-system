/**
 * 自習室の地図のドット絵（床・壁・家具・壁の飾り）。
 * 1タイル = 16ドット（論理座標では 32）。動かないものは最初に1回だけ描いてためておく。
 * 家具は奥行きの順に人と重ねるため、1つずつ別の絵にする（足もとの y で並べる）
 */
import {
  COLS,
  FURNITURE,
  ROWS,
  TILE,
  tileAt,
  WALL_DECOR,
  type Dir,
  type Furniture,
  type Tile,
} from "../../shared/study-map";
import { makeCanvas, outline, Px, shade } from "./pixel-avatar";

/** 1タイルのドット数 */
export const T = 16;
/** 1ドット = 論理座標 2 */
export const ART = TILE / T;

/** 決まった乱数（同じ場所はいつも同じ模様） */
function rnd(x: number, y: number, k = 0): number {
  let h = (x * 374761393 + y * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const isWall = (t: Tile) => t === "wall";
const isFloor = (t: Tile) => t !== "wall" && t !== "hedge";

// ───────── 床 ─────────

function floorTile(px: Px, t: Tile, tx: number, ty: number, frame: number) {
  const x = tx * T;
  const y = ty * T;
  switch (t) {
    case "wood": {
      px.r(x, y, T, T, "#eec58f");
      for (let row = 0; row < 4; row++) {
        const yy = y + row * 4;
        const tone = rnd(tx, ty * 4 + row) < 0.5 ? "#eec58f" : "#ebbf86";
        px.r(x, yy, T, 3, tone);
        px.r(x, yy + 3, T, 1, "#d9a86f");
        const seam = (((ty * 4 + row) * 7) % 16) as number;
        px.r(x + seam, yy, 1, 3, "#dcae76");
        if (rnd(tx, ty, row) < 0.25) px.r(x + ((seam + 6) % 14), yy + 1, 2, 1, "#f5d4a4");
      }
      return;
    }
    case "parquet": {
      for (let by = 0; by < 2; by++)
        for (let bx = 0; bx < 2; bx++) {
          const ox = x + bx * 8;
          const oy = y + by * 8;
          const horiz = (tx * 2 + bx + ty * 2 + by) % 2 === 0;
          px.r(ox, oy, 8, 8, "#c98e5a");
          for (let k = 0; k < 4; k++) {
            if (horiz) px.r(ox, oy + k * 2, 8, 1, "#d39a66");
            else px.r(ox + k * 2, oy, 1, 8, "#d39a66");
          }
          px.r(ox, oy + 7, 8, 1, "#b47c4b");
          px.r(ox + 7, oy, 1, 8, "#b47c4b");
        }
      return;
    }
    case "carpet": {
      px.r(x, y, T, T, "#cdc6f0");
      for (let k = 0; k < 16; k += 4) {
        px.p(x + k + ((ty % 2) * 2), y + k, "#bfb7ea");
        px.p(x + ((k + 8) % 16), y + ((k + 2) % 16), "#d9d3f6");
      }
      return;
    }
    case "stone": {
      px.r(x, y, T, T, "#efe6d6");
      px.r(x, y + 15, T, 1, "#d8ccb6");
      px.r(x + 15, y, 1, T, "#d8ccb6");
      px.r(x, y, T, 1, "#f8f2e8");
      px.r(x, y, 1, T, "#f8f2e8");
      if (rnd(tx, ty) < 0.3) px.r(x + 4 + Math.floor(rnd(tx, ty, 2) * 7), y + 5 + Math.floor(rnd(tx, ty, 3) * 6), 2, 1, "#e4d9c6");
      return;
    }
    case "grass": {
      px.r(x, y, T, T, "#93d36b");
      for (let k = 0; k < 7; k++) {
        const gx = x + Math.floor(rnd(tx, ty, k) * 15);
        const gy = y + Math.floor(rnd(tx, ty, k + 9) * 14);
        px.r(gx, gy, 1, 2, "#7cc057");
      }
      for (let k = 0; k < 3; k++) px.p(x + Math.floor(rnd(tx, ty, k + 20) * 16), y + Math.floor(rnd(tx, ty, k + 30) * 16), "#acdf86");
      const f = rnd(tx, ty, 40);
      if (f < 0.12) {
        const fx = x + 3 + Math.floor(rnd(tx, ty, 41) * 9);
        const fy = y + 3 + Math.floor(rnd(tx, ty, 42) * 9);
        const fc = f < 0.04 ? "#ffffff" : f < 0.08 ? "#ffe066" : "#ff9ec1";
        px.p(fx, fy - 1, fc);
        px.p(fx - 1, fy, fc);
        px.p(fx + 1, fy, fc);
        px.p(fx, fy + 1, fc);
        px.p(fx, fy, "#f7b733");
      }
      return;
    }
    case "path": {
      px.r(x, y, T, T, "#d8cdb8");
      // 丸い石だたみ
      for (const [sx, sy, sw, sh] of [
        [1, 1, 6, 5],
        [8, 0, 7, 6],
        [0, 8, 5, 6],
        [6, 7, 6, 7],
        [13, 8, 3, 6],
      ] as const) {
        const tone = rnd(tx, ty, sx + sy) < 0.5 ? "#ece3d3" : "#e4d9c5";
        px.r(x + sx + 1, y + sy, sw - 2, sh, tone);
        px.r(x + sx, y + sy + 1, sw, sh - 2, tone);
        px.r(x + sx + 1, y + sy + sh - 1, sw - 2, 1, "#c7baa2");
      }
      return;
    }
    case "water": {
      px.r(x, y, T, T, "#62b9ea");
      for (let k = 0; k < 3; k++) {
        const wx = x + Math.floor(rnd(tx, ty, k + frame * 7) * 12);
        const wy = y + 2 + k * 5;
        px.r(wx, wy, 4, 1, "#94d5f6");
      }
      if (rnd(tx, ty, 99 + frame) < 0.15) px.p(x + 7, y + 7, "#ffffff");
      // 岸
      const edge = "#e8dcc2";
      if (tileAt(tx, ty - 1) !== "water") {
        px.r(x, y, T, 2, edge);
        px.r(x, y + 2, T, 1, "#4f9fcf");
      }
      if (tileAt(tx, ty + 1) !== "water") px.r(x, y + 14, T, 2, edge);
      if (tileAt(tx - 1, ty) !== "water") px.r(x, y, 2, T, edge);
      if (tileAt(tx + 1, ty) !== "water") px.r(x + 14, y, 2, T, edge);
      return;
    }
    default:
      return;
  }
}

// ───────── 壁 ─────────

/** 下に向かって、床まであと何タイルか（壁が続く数＋1） */
function depthToFloor(tx: number, ty: number): number {
  for (let d = 1; d <= 3; d++) {
    const t = tileAt(tx, ty + d);
    if (isFloor(t)) return d;
    if (!isWall(t)) return 99;
  }
  return 99;
}

interface WallStyle {
  paper: string;
  paperLine: string;
  wains: string;
  wainsLine: string;
  base: string;
}

/** 壁紙は、その壁が面している部屋で変える */
function wallStyleFor(floor: Tile): WallStyle {
  switch (floor) {
    case "wood":
      return { paper: "#fbf1de", paperLine: "#f3e4c8", wains: "#9fd6c4", wainsLine: "#86c4b0", base: "#8a6a4f" };
    case "parquet":
      return { paper: "#fde3d3", paperLine: "#f7d2bd", wains: "#c79565", wainsLine: "#b07f52", base: "#7a5638" };
    case "carpet":
      return { paper: "#ece6fb", paperLine: "#ddd4f6", wains: "#b6a8e6", wainsLine: "#a191db", base: "#6f5f9e" };
    case "stone":
      return { paper: "#f3efe7", paperLine: "#e6dfd2", wains: "#d9c9a8", wainsLine: "#c8b48e", base: "#8a7558" };
    default:
      // 外（中庭）に面した壁: レンガ
      return { paper: "#e5a77f", paperLine: "#cf8f69", wains: "#d29470", wainsLine: "#b97a58", base: "#8b5a3c" };
  }
}

const CAP = "#7b6a92";
const CAP_LIGHT = "#9a8ab2";
const CAP_DARK = "#5e4f75";

function wallTile(px: Px, tx: number, ty: number) {
  const x = tx * T;
  const y = ty * T;
  const d = depthToFloor(tx, ty);
  const capAbove = !isWall(tileAt(tx, ty - 1)) || depthToFloor(tx, ty - 1) > 2;
  if (d <= 2) {
    // 壁の面（d=1 が下、d=2 が上）
    const floor = tileAt(tx, ty + d);
    const s = wallStyleFor(floor);
    const brick = floor === "grass" || floor === "path";
    if (brick) {
      px.r(x, y, T, T, s.paper);
      for (let row = 0; row < 4; row++) {
        px.r(x, y + row * 4 + 3, T, 1, s.paperLine);
        const off = (row + ty) % 2 ? 0 : 4;
        for (let k = off; k < T; k += 8) px.r(x + k, y + row * 4, 1, 3, s.paperLine);
      }
    } else {
      px.r(x, y, T, T, s.paper);
      for (let k = 2; k < T; k += 5) px.r(x + k, y, 1, T, s.paperLine);
    }
    if (d === 1) {
      // 腰板と幅木
      px.r(x, y + 8, T, 6, s.wains);
      px.r(x, y + 8, T, 1, shade(s.wains, 0.25));
      for (let k = 3; k < T; k += 8) px.r(x + k, y + 9, 1, 5, s.wainsLine);
      px.r(x, y + 14, T, 2, s.base);
    }
    if (capAbove && (d === 2 || (d === 1 && !isWall(tileAt(tx, ty - 1))))) {
      px.r(x, y, T, 3, CAP);
      px.r(x, y, T, 1, CAP_LIGHT);
      px.r(x, y + 3, T, 1, CAP_DARK);
    }
    // 横の壁の端に影
    if (!isWall(tileAt(tx - 1, ty)) || depthToFloor(tx - 1, ty) > 2) px.r(x, y + 3, 1, T - 3, "rgba(0,0,0,0.12)");
    if (!isWall(tileAt(tx + 1, ty)) || depthToFloor(tx + 1, ty) > 2) px.r(x + 15, y + 3, 1, T - 3, "rgba(0,0,0,0.12)");
    return;
  }
  // 壁の上（天井から見た厚み）
  px.r(x, y, T, T, CAP);
  for (let k = 0; k < T; k += 4) px.r(x + ((k + ty * 2) % T), y + k, 2, 1, CAP_LIGHT);
  if (isFloor(tileAt(tx - 1, ty))) px.r(x, y, 1, T, CAP_DARK);
  if (isFloor(tileAt(tx + 1, ty))) px.r(x + 15, y, 1, T, CAP_DARK);
  if (isFloor(tileAt(tx, ty - 1))) px.r(x, y, T, 1, CAP_LIGHT);
}

function hedgeTile(px: Px, tx: number, ty: number) {
  const x = tx * T;
  const y = ty * T;
  px.r(x, y, T, T, "#4f9a45");
  for (let k = 0; k < 6; k++) {
    const bx = x + Math.floor(rnd(tx, ty, k) * 12);
    const by = y + Math.floor(rnd(tx, ty, k + 6) * 12);
    px.r(bx, by, 5, 4, "#5fb052");
    px.r(bx + 1, by, 2, 1, "#7cc86a");
  }
  if (isFloor(tileAt(tx, ty - 1))) {
    px.r(x, y, T, 2, "#6fbe5e");
    px.r(x, y, T, 1, "#8fd47a");
  }
  if (isFloor(tileAt(tx - 1, ty))) px.r(x, y, 2, T, "#3f8337");
}

/** 壁のすぐ下の床に落ちる影 */
function floorShadow(px: Px, tx: number, ty: number) {
  const x = tx * T;
  const y = ty * T;
  if (!isFloor(tileAt(tx, ty)) || tileAt(tx, ty) === "water") return;
  const up = tileAt(tx, ty - 1);
  if (up === "wall" || up === "hedge") px.r(x, y, T, 3, "rgba(60,40,80,0.16)");
  if (tileAt(tx - 1, ty) === "wall") px.r(x, y, 2, T, "rgba(60,40,80,0.12)");
}

// ───────── 壁の飾り ─────────

function wallDecor(px: Px, kind: string, x: number, y: number, w: number, h: number) {
  const ctx = px.ctx;
  ctx.save();
  switch (kind) {
    case "window": {
      px.r(x + 2, y + 4, w - 4, h - 9, "#ffffff");
      px.r(x + 4, y + 6, w - 8, h - 13, "#a9dcf7");
      px.r(x + 4, y + 6, w - 8, 4, "#c4e8fb");
      // 雲
      px.r(x + 7, y + 11, 6, 2, "#ffffff");
      px.r(x + 9, y + 10, 3, 1, "#ffffff");
      px.r(x + w / 2 - 1, y + 6, 2, h - 13, "#ffffff");
      px.r(x + 4, y + 6 + Math.floor((h - 13) / 2), w - 8, 1, "#ffffff");
      // カーテン
      px.r(x + 1, y + 3, 4, h - 8, "#f6a5b8");
      px.r(x + w - 5, y + 3, 4, h - 8, "#f6a5b8");
      px.r(x + 2, y + 3, 1, h - 8, "#f9c3d0");
      px.r(x + w - 4, y + 3, 1, h - 8, "#f9c3d0");
      px.r(x, y + 2, w, 2, "#a1754f");
      px.r(x + 1, y + h - 5, w - 2, 2, "#e9e2d6");
      return void ctx.restore();
    }
    case "board": {
      px.r(x + 1, y + 4, w - 2, h - 10, "#9aa3ad");
      px.r(x + 2, y + 5, w - 4, h - 12, "#ffffff");
      // 板書
      px.r(x + 5, y + 8, 14, 1, "#4f7fd9");
      px.r(x + 5, y + 11, 9, 1, "#4f7fd9");
      px.r(x + 22, y + 8, 1, 7, "#e05a5a");
      px.r(x + 20, y + 11, 5, 1, "#e05a5a");
      px.r(x + 30, y + 8, 12, 1, "#3fae6a");
      px.r(x + 30, y + 12, 18, 1, "#3fae6a");
      px.r(x + 4, y + h - 7, w - 8, 2, "#c3c9cf");
      px.r(x + 10, y + h - 8, 4, 1, "#e05a5a");
      px.r(x + 16, y + h - 8, 4, 1, "#4f7fd9");
      return void ctx.restore();
    }
    case "clock": {
      px.r(x + 3, y + 3, 10, 10, "#ffffff");
      px.r(x + 4, y + 2, 8, 12, "#ffffff");
      px.r(x + 2, y + 4, 12, 8, "#ffffff");
      px.r(x + 7, y + 4, 1, 5, "#2d2438");
      px.r(x + 7, y + 8, 4, 1, "#2d2438");
      px.p(x + 7, y + 3, "#e05a5a");
      outlineRect(px, x + 2, y + 2, 12, 12, "#f0a35e");
      return void ctx.restore();
    }
    case "tv": {
      px.r(x + 2, y + 3, w - 4, h - 8, "#2d2a3a");
      px.r(x + 4, y + 5, w - 8, h - 12, "#7fd1f0");
      px.r(x + 4, y + h - 11, w - 8, 4, "#8fd36b");
      px.r(x + 10, y + 9, 6, 6, "#ffe066");
      px.r(x + 24, y + 11, 8, 4, "#ffffff");
      px.r(x + w / 2 - 4, y + h - 5, 8, 2, "#4a4658");
      return void ctx.restore();
    }
    case "menu": {
      px.r(x + 2, y + 3, w - 4, h - 8, "#8a5a3a");
      px.r(x + 4, y + 5, w - 8, h - 12, "#2f4a3c");
      for (let k = 0; k < 3; k++) px.r(x + 8, y + 9 + k * 4, w - 22, 1, "#e8efe9");
      // カップ
      px.r(x + w - 12, y + 9, 5, 5, "#ffffff");
      px.r(x + w - 7, y + 10, 2, 2, "#ffffff");
      px.r(x + w - 11, y + 7, 1, 1, "#e8efe9");
      return void ctx.restore();
    }
    case "poster": {
      px.r(x + 6, y + 4, w - 12, h - 10, "#fff4d6");
      px.r(x + 6, y + 4, w - 12, 3, "#9b7be0");
      // 「しー」の顔
      px.r(x + w / 2 - 5, y + 10, 10, 10, "#ffd36e");
      px.r(x + w / 2 - 3, y + 13, 2, 2, "#2d2438");
      px.r(x + w / 2 + 1, y + 13, 2, 2, "#2d2438");
      px.r(x + w / 2 - 1, y + 16, 2, 4, "#f2a07b");
      return void ctx.restore();
    }
    case "notice": {
      px.r(x + 3, y + 4, w - 6, h - 10, "#c8955f");
      px.r(x + 5, y + 6, 8, 7, "#ffffff");
      px.r(x + 15, y + 7, 9, 6, "#ffe9a8");
      px.r(x + 8, y + 15, 10, 5, "#c9ecff");
      px.p(x + 8, y + 6, "#e05a5a");
      px.p(x + 19, y + 7, "#4f7fd9");
      return void ctx.restore();
    }
  }
  ctx.restore();
}

function outlineRect(px: Px, x: number, y: number, w: number, h: number, c: string) {
  px.r(x, y, w, 1, c);
  px.r(x, y + h - 1, w, 1, c);
  px.r(x, y, 1, h, c);
  px.r(x + w - 1, y, 1, h, c);
}

// ───────── じゅうたん（床に直接描く） ─────────

const RUGS = [
  { base: "#f7b7a3", border: "#fbe7d6", pattern: "#f29c86" },
  { base: "#a8dcc9", border: "#eaf7f1", pattern: "#8ccbb5" },
  { base: "#b9aee8", border: "#e8e3fa", pattern: "#a497de" },
  { base: "#f6d27a", border: "#fff3cf", pattern: "#eebd55" },
];

function rug(px: Px, f: Furniture) {
  const r = RUGS[f.variant ?? 0] ?? RUGS[0];
  const x = f.tx * T + 1;
  const y = f.ty * T + 1;
  const w = f.tw * T - 2;
  const h = f.th * T - 2;
  px.r(x + 1, y, w - 2, h, r.border);
  px.r(x, y + 1, w, h - 2, r.border);
  px.r(x + 3, y + 3, w - 6, h - 6, r.base);
  for (let k = 6; k < w - 6; k += 6) for (let j = 6; j < h - 6; j += 6) px.p(x + k, y + j, r.pattern);
  px.r(x + 3, y + 3, w - 6, 1, r.pattern);
  px.r(x + 3, y + h - 4, w - 6, 1, r.pattern);
  px.r(x + 1, y + h, w - 2, 1, "rgba(0,0,0,0.08)");
}

// ───────── 背景（床・壁・じゅうたん・壁の飾り） ─────────

let bgFrames: HTMLCanvasElement[] | null = null;

/** 背景の絵（水がゆれる2コマ） */
export function backgrounds(): HTMLCanvasElement[] {
  if (bgFrames) return bgFrames;
  bgFrames = [0, 1].map((frame) => {
    const c = makeCanvas(COLS * T, ROWS * T);
    const px = new Px(c.getContext("2d")!);
    for (let ty = 0; ty < ROWS; ty++)
      for (let tx = 0; tx < COLS; tx++) {
        const t = tileAt(tx, ty);
        if (t === "wall") wallTile(px, tx, ty);
        else if (t === "hedge") hedgeTile(px, tx, ty);
        else floorTile(px, t, tx, ty, frame);
      }
    for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) floorShadow(px, tx, ty);
    for (const f of FURNITURE) if (f.kind === "rug") rug(px, f);
    for (const d of WALL_DECOR) wallDecor(px, d.kind, d.tx * T, d.ty * T, d.tw * T, d.th * T);
    return c;
  });
  return bgFrames;
}

// ───────── 家具 ─────────

export interface Prop {
  canvas: HTMLCanvasElement;
  /** 絵の左上（ドット、地図全体の座標） */
  x: number;
  y: number;
  /** 重ねる順（論理座標の y。人の足もとと比べる） */
  sortY: number;
}

const WOOD = "#c48a55";
const WOOD_LIGHT = "#dba673";
const WOOD_DARK = "#9c6a3e";
const LEAF = "#5cb85c";
const LEAF_LIGHT = "#86d27a";
const LEAF_DARK = "#3f9449";
const BOOKS = ["#e05a5a", "#4f8fe0", "#f2c94c", "#5cc28a", "#ef7fa8", "#9b7be0", "#f28b50"];

/** 家具を1つ描く。(ox, oy) は絵の中での足もとのタイルの左上 */
function drawProp(f: Furniture): { canvas: HTMLCanvasElement; ox: number; oy: number; sortY: number } | null {
  const w = f.tw * T;
  const h = f.th * T;
  const pad = 2;
  const up = { desk: 12, chair: 8, carrel: 14, shelf: 18, plant: 12, bigPlant: 22, sofa: 9, armchair: 9, coffeeTable: 6, counter: 14, stool: 2, vending: 20, cafeTable: 8, piano: 16, tree: 34, bench: 6, flowerbed: 8, lampPost: 30, waterServer: 16, bush: 4, floorLamp: 24, beanbag: 4, rug: 0 }[f.kind];
  const side = f.kind === "tree" ? 16 : 0;
  const cw = w + pad * 2 + side * 2;
  const ch = h + up + pad * 2;
  const c = makeCanvas(cw, ch);
  const ctx = c.getContext("2d")!;
  const px = new Px(ctx);
  ctx.translate(pad + side, pad + up);
  // 足もとのタイルの左上が (0, 0)
  const tileBottom = (f.ty + f.th) * TILE;
  let sortY = tileBottom - 1;
  let doOutline = true;
  const v = f.variant ?? 0;
  switch (f.kind) {
    case "desk": {
      // 天板
      px.r(0, -2, w, 11, "#f6dfb9");
      px.r(0, -2, w, 1, "#fff0d6");
      px.r(0, 9, w, 4, "#d6a774");
      px.r(0, 12, w, 1, "#b8885a");
      px.r(1, 13, 2, 3, "#9c6a3e");
      px.r(w - 3, 13, 2, 3, "#9c6a3e");
      // 上の席: ノートPC（ふた）
      for (const cx of [8, w - 8]) {
        px.r(cx - 5, -9, 10, 7, "#c6ccd6");
        px.r(cx - 5, -9, 10, 1, "#e3e7ee");
        px.p(cx, -6, "#ffffff");
        px.r(cx - 5, -2, 10, 2, "#9aa3ae");
        // 下の席: ノート
        px.r(cx - 5, 3, 10, 5, "#ffffff");
        px.r(cx - 5, 3, 1, 5, "#e05a5a");
        px.r(cx - 3, 5, 6, 1, "#a9c7f0");
        px.r(cx - 3, 7, 4, 1, "#a9c7f0");
        px.r(cx + 3, 2, 1, 4, "#f2c94c");
      }
      // まんなか: 小物
      const mid = w / 2;
      if (v % 3 === 0) {
        px.r(mid - 2, -4, 4, 4, "#e9845a");
        px.r(mid - 3, -9, 6, 5, LEAF);
        px.r(mid - 1, -11, 2, 2, LEAF_LIGHT);
      } else if (v % 3 === 1) {
        px.r(mid - 4, 0, 8, 2, BOOKS[v % 7]!);
        px.r(mid - 3, -2, 7, 2, BOOKS[(v + 2) % 7]!);
        px.r(mid - 4, -4, 8, 2, BOOKS[(v + 4) % 7]!);
      } else {
        px.r(mid - 1, -8, 2, 8, "#5a5a6a");
        px.r(mid - 4, -11, 7, 4, "#f2c94c");
        px.r(mid - 3, 0, 6, 1, "#5a5a6a");
      }
      break;
    }
    case "chair": {
      const seat = v === 1 ? WOOD : v === 2 ? "#9b8fd8" : "#5cc2b5";
      const seatD = shade(seat, -0.2);
      const seatL = shade(seat, 0.25);
      if (f.dir === "down") {
        px.r(3, -6, 10, 8, seat);
        px.r(3, -6, 10, 1, seatL);
        px.r(3, 2, 10, 6, seatD);
        px.r(4, 3, 8, 4, seat);
        px.r(7, 8, 2, 4, "#6b6b7b");
        px.r(4, 12, 8, 1, "#6b6b7b");
        sortY = f.ty * TILE + 2;
      } else if (f.dir === "up") {
        px.r(4, 2, 8, 5, seat);
        px.r(7, 7, 2, 4, "#6b6b7b");
        px.r(4, 11, 8, 1, "#6b6b7b");
        px.r(3, 6, 10, 5, seatD);
        px.r(3, 6, 10, 1, seatL);
        sortY = tileBottom + 2;
      } else {
        const back = f.dir === "right" ? 2 : 11;
        px.r(3, 3, 10, 6, seat);
        px.r(back, -5, 3, 12, seatD);
        px.r(back, -5, 3, 1, seatL);
        px.r(7, 9, 2, 4, "#6b6b7b");
        px.r(4, 13, 8, 1, "#6b6b7b");
        sortY = f.ty * TILE + 2;
      }
      break;
    }
    case "stool": {
      px.r(3, 1, 10, 6, "#e05a5a");
      px.r(3, 1, 10, 1, "#f08a8a");
      px.r(7, 7, 2, 6, "#8a8a9a");
      px.r(4, 13, 8, 1, "#8a8a9a");
      sortY = f.ty * TILE + 2;
      break;
    }
    case "carrel": {
      const panel = ["#a9c6e8", "#f3c6d6", "#c9e5b8"][v % 3]!;
      px.r(0, -12, 16, 4, panel);
      px.r(0, -12, 16, 1, shade(panel, 0.3));
      px.r(0, -12, 2, 24, shade(panel, -0.1));
      px.r(14, -12, 2, 24, shade(panel, -0.1));
      px.r(2, -8, 12, 12, "#f6dfb9");
      px.r(2, 4, 12, 4, "#d6a774");
      px.r(5, 0, 6, 4, "#ffffff");
      px.r(5, 0, 1, 4, "#4f8fe0");
      px.r(10, -7, 1, 5, "#5a5a6a");
      px.r(8, -8, 4, 2, "#f2c94c");
      px.r(2, 8, 2, 6, WOOD_DARK);
      px.r(12, 8, 2, 6, WOOD_DARK);
      break;
    }
    case "shelf": {
      px.r(0, -18, w, h + 18, WOOD);
      px.r(0, -18, w, 2, WOOD_LIGHT);
      px.r(2, -15, w - 4, 29, WOOD_DARK);
      for (let row = 0; row < 3; row++) {
        const yy = -15 + row * 10;
        let xx = 3;
        let k = row * 3 + v;
        while (xx < w - 4) {
          const bw = 2 + ((k * 7) % 3);
          const bh = 6 + ((k * 5) % 3);
          px.r(xx, yy + 9 - bh, bw, bh, BOOKS[k % BOOKS.length]!);
          px.r(xx, yy + 9 - bh, bw, 1, shade(BOOKS[k % BOOKS.length]!, 0.3));
          xx += bw + (k % 4 === 0 ? 2 : 0);
          k++;
        }
        px.r(2, yy + 9, w - 4, 1, WOOD_LIGHT);
      }
      break;
    }
    case "plant":
    case "bigPlant": {
      const big = f.kind === "bigPlant";
      px.r(3, 7, 10, 8, "#e9845a");
      px.r(3, 7, 10, 2, "#f2a37f");
      px.r(4, 14, 8, 1, "#c96a42");
      const top = big ? -20 : -10;
      // 葉っぱのかたまり
      const blobs = big
        ? [
            [2, top + 4, 12, 10],
            [-1, top + 10, 8, 8],
            [9, top + 10, 8, 8],
            [4, top, 8, 8],
            [1, top + 16, 14, 8],
          ]
        : [
            [2, top + 4, 12, 9],
            [0, top + 9, 7, 7],
            [9, top + 9, 7, 7],
            [5, top + 1, 6, 6],
          ];
      for (const [bx, by, bw, bh] of blobs) {
        px.r(bx! + 1, by!, bw! - 2, bh!, LEAF);
        px.r(bx!, by! + 1, bw!, bh! - 2, LEAF);
        px.r(bx! + 2, by! + 1, 3, 2, LEAF_LIGHT);
        px.r(bx! + 1, by! + bh! - 2, bw! - 2, 1, LEAF_DARK);
      }
      break;
    }
    case "sofa": {
      const col = v === 1 ? "#8fc7e8" : "#f4a6b8";
      const d = shade(col, -0.18);
      const l = shade(col, 0.25);
      if (f.dir === "down") {
        px.r(0, -9, w, 11, d);
        px.r(0, -9, w, 2, l);
        px.r(0, 1, w, 10, col);
        for (let k = 1; k < f.tw; k++) px.r(k * 16, 2, 1, 8, d);
        px.r(-1, -3, 4, 15, d);
        px.r(w - 3, -3, 4, 15, d);
        px.r(0, 11, w, 2, shade(col, -0.35));
        sortY = f.ty * TILE + 2;
      } else {
        px.r(0, -2, w, 10, col);
        for (let k = 1; k < f.tw; k++) px.r(k * 16, -1, 1, 8, d);
        px.r(0, 6, w, 9, d);
        px.r(0, 6, w, 2, l);
        px.r(-1, -2, 4, 14, d);
        px.r(w - 3, -2, 4, 14, d);
        sortY = tileBottom + 2;
      }
      break;
    }
    case "armchair": {
      const col = v === 1 ? "#f2c94c" : "#8fd3b9";
      const d = shade(col, -0.2);
      const l = shade(col, 0.25);
      if (f.dir === "left" || f.dir === "right") {
        const back = f.dir === "right" ? 0 : 11;
        px.r(1, -2, 14, 14, col);
        px.r(back, -8, 5, 20, d);
        px.r(back, -8, 5, 2, l);
        px.r(1, -4, 14, 3, d);
        px.r(1, 10, 14, 3, d);
      } else {
        px.r(1, -8, 14, 9, d);
        px.r(1, 1, 14, 10, col);
        px.r(0, -3, 3, 14, d);
        px.r(13, -3, 3, 14, d);
      }
      sortY = f.ty * TILE + 2;
      break;
    }
    case "beanbag": {
      const col = ["#ff9ec1", "#8fd3f5", "#b6a8e6"][v % 3]!;
      px.r(1, 2, 14, 12, col);
      px.r(3, 0, 10, 15, col);
      px.r(4, 1, 5, 3, shade(col, 0.3));
      px.r(2, 12, 12, 2, shade(col, -0.2));
      sortY = f.ty * TILE + 2;
      break;
    }
    case "coffeeTable": {
      const top = v === 1 ? "#e9d3b0" : WOOD_LIGHT;
      px.r(1, -2, w - 2, h - 2, top);
      px.r(1, -2, w - 2, 1, shade(top, 0.3));
      px.r(1, h - 4, w - 2, 3, WOOD_DARK);
      px.r(2, h - 1, 2, 2, WOOD_DARK);
      px.r(w - 4, h - 1, 2, 2, WOOD_DARK);
      // ケーキとカップ
      px.r(6, 2, 5, 4, "#ffffff");
      px.r(6, 2, 5, 1, "#ff9ec1");
      px.p(8, 1, "#e05a5a");
      px.r(w - 11, 3, 4, 3, "#ffffff");
      px.r(w - 7, 4, 1, 1, "#ffffff");
      if (f.th > 1) px.r(w / 2 - 3, 8, 6, 4, "#9fd6c4");
      break;
    }
    case "counter": {
      px.r(0, -6, w, 8, "#f4f1ea");
      px.r(0, -6, w, 1, "#ffffff");
      px.r(0, 2, w, 13, "#a8744a");
      for (let k = 4; k < w; k += 8) px.r(k, 4, 1, 10, "#946339");
      px.r(0, 14, w, 2, "#7a5235");
      // コーヒーマシン
      px.r(6, -14, 10, 9, "#4a4a5c");
      px.r(8, -12, 6, 3, "#9aa3ae");
      px.r(10, -8, 2, 2, "#2d2438");
      // ケーキのケース
      px.r(28, -12, 18, 7, "#d9f1fb");
      px.r(30, -9, 4, 3, "#ffd3e0");
      px.r(36, -9, 4, 3, "#ffe9a8");
      px.r(42, -9, 3, 3, "#ffd3e0");
      // カップ
      for (const k of [60, 66, 72]) {
        px.r(k, -9, 4, 4, "#ffffff");
        px.p(k + 4, -8, "#ffffff");
      }
      px.r(86, -13, 12, 8, "#f2c94c");
      px.r(88, -11, 8, 3, "#2d2438");
      break;
    }
    case "vending": {
      const col = v === 1 ? "#4f8fe0" : "#e95f6a";
      px.r(0, -20, 16, 35, col);
      px.r(0, -20, 16, 2, shade(col, 0.3));
      px.r(2, -16, 12, 16, "#e8f6fd");
      for (let row = 0; row < 3; row++) for (let k = 0; k < 3; k++) px.r(3 + k * 4, -14 + row * 5, 2, 4, BOOKS[(row * 3 + k + v) % BOOKS.length]!);
      px.r(2, 2, 12, 4, "#2d2438");
      px.r(11, -2, 2, 3, "#f2c94c");
      break;
    }
    case "cafeTable": {
      px.r(1, -2, 14, 10, "#ffffff");
      px.r(0, 0, 16, 6, "#ffffff");
      px.r(1, 6, 14, 2, "#d8d8e0");
      px.r(7, 8, 2, 6, "#6b6b7b");
      px.r(4, 13, 8, 1, "#6b6b7b");
      px.r(4, 0, 3, 3, "#c48a55");
      px.r(10, -1, 2, 3, "#ff9ec1");
      px.p(10, -2, "#5cb85c");
      break;
    }
    case "piano": {
      px.r(0, -16, w, 26, "#2f2b3a");
      px.r(0, -16, w, 2, "#4a4558");
      px.r(2, -2, w - 4, 4, "#ffffff");
      for (let k = 3; k < w - 3; k += 3) px.r(k, -2, 1, 2, "#2f2b3a");
      px.r(4, -12, 8, 6, "#f4f1ea");
      px.r(2, 10, 2, 5, "#2f2b3a");
      px.r(w - 4, 10, 2, 5, "#2f2b3a");
      break;
    }
    case "tree": {
      px.r(6, -2, 4, 16, "#8b5a3c");
      px.r(6, -2, 1, 16, "#a8714d");
      px.r(4, 13, 8, 2, "#6f4a32");
      const blobs = [
        [-8, -26, 32, 18],
        [-12, -18, 16, 14],
        [12, -18, 16, 14],
        [-4, -34, 24, 14],
        [-2, -12, 20, 10],
      ];
      for (const [bx, by, bw, bh] of blobs) {
        px.r(bx! + 2, by!, bw! - 4, bh!, LEAF_DARK);
        px.r(bx!, by! + 2, bw!, bh! - 4, LEAF_DARK);
      }
      for (const [bx, by, bw, bh] of blobs) {
        px.r(bx! + 3, by! + 1, bw! - 6, bh! - 4, LEAF);
        px.r(bx! + 5, by! + 2, 5, 3, LEAF_LIGHT);
      }
      px.p(0, -20, "#ff9ec1");
      px.p(14, -26, "#ffffff");
      px.p(8, -14, "#ff9ec1");
      break;
    }
    case "bench": {
      const slat = v === 1 ? "#dba673" : "#c48a55";
      if (f.dir === "down") {
        px.r(0, -6, w, 3, slat);
        px.r(0, -2, w, 3, slat);
        px.r(0, 3, w, 4, shade(slat, 0.15));
        px.r(0, 7, w, 4, slat);
        px.r(2, 11, 2, 4, "#4a4a5c");
        px.r(w - 4, 11, 2, 4, "#4a4a5c");
        sortY = f.ty * TILE + 2;
      } else {
        px.r(0, 0, w, 4, shade(slat, 0.15));
        px.r(0, 4, w, 4, slat);
        px.r(0, 9, w, 3, slat);
        px.r(0, 13, w, 2, slat);
        px.r(2, 8, 2, 7, "#4a4a5c");
        px.r(w - 4, 8, 2, 7, "#4a4a5c");
        sortY = tileBottom + 2;
      }
      break;
    }
    case "flowerbed": {
      px.r(0, 2, w, 12, WOOD);
      px.r(0, 2, w, 2, WOOD_LIGHT);
      px.r(2, -2, w - 4, 6, "#7a5235");
      const colors = [["#ff6f9c", "#ffd36e"], ["#ffffff", "#ff9ec1"], ["#9b7be0", "#ffe066"]][v % 3]!;
      for (let k = 3; k < w - 3; k += 4) {
        px.r(k, -6, 1, 5, LEAF_DARK);
        px.r(k - 1, -8, 3, 3, colors[(k / 4) % 2 | 0]!);
        px.p(k, -7, "#ffe066");
        px.r(k + 1, -3, 2, 1, LEAF);
      }
      break;
    }
    case "lampPost": {
      px.r(7, -18, 2, 32, "#4a4a5c");
      px.r(5, 12, 6, 2, "#4a4a5c");
      px.r(4, -26, 8, 8, "#4a4a5c");
      px.r(5, -25, 6, 6, "#ffe9a8");
      px.r(3, -27, 10, 2, "#4a4a5c");
      break;
    }
    case "floorLamp": {
      px.r(7, -14, 2, 26, "#6b6b7b");
      px.r(4, 12, 8, 2, "#6b6b7b");
      px.r(2, -22, 12, 8, "#fff0c2");
      px.r(3, -23, 10, 1, "#fff0c2");
      px.r(2, -15, 12, 1, "#e8d199");
      break;
    }
    case "waterServer": {
      px.r(3, 0, 10, 15, "#f4f1ea");
      px.r(3, 0, 10, 1, "#ffffff");
      px.r(4, -14, 8, 14, "#9fdcf7");
      px.r(5, -13, 2, 10, "#cdeefc");
      px.r(4, -15, 8, 1, "#4f8fe0");
      px.r(6, 4, 2, 2, "#e05a5a");
      px.r(9, 4, 2, 2, "#4f8fe0");
      break;
    }
    case "bush": {
      px.r(1, -3, 14, 15, LEAF_DARK);
      px.r(0, 0, 16, 10, LEAF_DARK);
      px.r(2, -2, 12, 11, LEAF);
      px.r(4, -1, 4, 3, LEAF_LIGHT);
      px.p(10, 2, "#ff9ec1");
      px.p(5, 5, "#ffffff");
      break;
    }
    default:
      doOutline = false;
      return null;
  }
  if (doOutline) outline(c);
  return { canvas: c, ox: pad + side, oy: pad + up, sortY };
}

let props: Prop[] | null = null;

/** 家具の絵（一度だけ描く） */
export function furnitureProps(): Prop[] {
  if (props) return props;
  props = [];
  for (const f of FURNITURE) {
    if (f.kind === "rug") continue;
    const p = drawProp(f);
    if (!p) continue;
    props.push({ canvas: p.canvas, x: f.tx * T - p.ox, y: f.ty * T - p.oy, sortY: p.sortY });
  }
  return props;
}

// ───────── 扉（ルームの入口。状態で変わるので毎回描く） ─────────

const doorCache = new Map<string, HTMLCanvasElement>();

/** 扉の絵（2×2 タイル）。open: 今入れる */
export function doorSprite(open: boolean): HTMLCanvasElement {
  const key = open ? "open" : "closed";
  const hit = doorCache.get(key);
  if (hit) return hit;
  const c = makeCanvas(32, 32);
  const px = new Px(c.getContext("2d")!);
  // 枠
  px.r(4, 2, 24, 30, "#f4f1ea");
  px.r(4, 2, 24, 2, "#ffffff");
  if (open) {
    // 開いた扉: 中が明るい
    px.r(7, 5, 18, 27, "#fff3c4");
    px.r(7, 5, 18, 4, "#ffe08a");
    px.r(9, 12, 14, 18, "#ffe9a8");
    px.r(20, 5, 5, 27, "#c98e5a");
    px.r(21, 7, 3, 10, "#dba673");
    px.r(21, 20, 3, 10, "#dba673");
  } else {
    px.r(7, 5, 18, 27, "#c98e5a");
    px.r(8, 6, 7, 11, "#dba673");
    px.r(17, 6, 7, 11, "#dba673");
    px.r(8, 19, 7, 11, "#dba673");
    px.r(17, 19, 7, 11, "#dba673");
    px.r(21, 18, 2, 2, "#f2c94c");
  }
  // 名札の板
  px.r(10, 0, 12, 4, open ? "#5cc28a" : "#9aa3ae");
  outline(c);
  doorCache.set(key, c);
  return c;
}

/** 会議室の扉の絵（2×2 タイル、ガラスの扉）。inUse: だれかが使っている */
export function meetingDoorSprite(inUse: boolean): HTMLCanvasElement {
  const key = inUse ? "meeting-used" : "meeting-free";
  const hit = doorCache.get(key);
  if (hit) return hit;
  const c = makeCanvas(32, 32);
  const px = new Px(c.getContext("2d")!);
  // 枠
  px.r(3, 2, 26, 30, "#5b6b84");
  px.r(3, 2, 26, 2, "#7a8aa6");
  // ガラス（中が明るい＝使っている）
  const glass = inUse ? "#ffe9a8" : "#bfe3f5";
  const glassLight = inUse ? "#fff6d6" : "#e2f4fc";
  px.r(6, 5, 9, 27, glass);
  px.r(17, 5, 9, 27, glass);
  px.r(7, 6, 2, 12, glassLight);
  px.r(18, 6, 2, 12, glassLight);
  px.r(15, 5, 2, 27, "#5b6b84");
  // 取っ手
  px.r(13, 16, 1, 5, "#e9edf3");
  px.r(18, 16, 1, 5, "#e9edf3");
  // 上のランプ
  px.r(11, 0, 10, 4, inUse ? "#f2a33c" : "#5cc28a");
  outline(c);
  doorCache.set(key, c);
  return c;
}

/** 向きを、動いた量から決める */
export function dirOf(dx: number, dy: number, prev: Dir): Dir {
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return prev;
  if (Math.abs(dx) > Math.abs(dy) * 1.1) return dx < 0 ? "left" : "right";
  return dy < 0 ? "up" : "down";
}
