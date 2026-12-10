/**
 * ホワイトボード（画面とサーバーで共通）。
 * 外部サービスは使わず、アプリ内の簡単なもの。内容は保存しない（ルームが閉じると消える）。
 * 座標はボードの論理座標（横 WB_WIDTH × 縦 WB_HEIGHT）。画面の大きさに合わせて拡大・縮小して描く。
 * 画像は data URL（png / jpeg / webp / gif）でボードに持つ。画面で縮めてから送る。
 */
import { z } from "zod";

export const WB_WIDTH = 1600;
export const WB_HEIGHT = 1000;
/** ページ数の上限 */
export const WB_MAX_PAGES = 20;
/** 1つのボードに置ける物の数の上限（メモリを使いすぎないため） */
export const WB_MAX_ITEMS = 5000;
/** 1本の線の点の数の上限（x, y で2つずつ） */
export const WB_MAX_POINTS = 4000;
export const WB_MAX_TEXT = 2000;
/** 画像1枚の data URL の長さの上限（約 300KB。WebSocket の1通の上限 512KB に収める） */
export const WB_MAX_IMAGE_CHARS = 400_000;
/** 1つのボードの画像の合計の上限（サーバーのメモリを使いすぎないため） */
export const WB_MAX_IMAGE_TOTAL = 12_000_000;
/** 1つのボードの画像の枚数の上限 */
export const WB_MAX_IMAGES = 60;

/** 文字の大きさの段階（論理座標。「A−」「A＋」で1段ずつ変える） */
export const WB_TEXT_SIZES = [20, 28, 40, 56, 80, 110, 150] as const;

export const WB_COLORS = ["#0f172a", "#dc2626", "#2563eb", "#16a34a", "#f59e0b", "#9333ea", "#ffffff"] as const;

const id = z.string().min(1).max(40);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const coord = z.number().finite().min(-WB_WIDTH).max(WB_WIDTH * 2);
const page = z.number().int().min(0).max(WB_MAX_PAGES - 1);

const StrokeSchema = z.object({
  id,
  page,
  kind: z.literal("stroke"),
  /** pen: ふつうのペン、marker: 半透明の蛍光ペン */
  tool: z.enum(["pen", "marker"]).default("pen"),
  color,
  width: z.number().min(1).max(60),
  /** [x0, y0, x1, y1, …] */
  points: z.array(coord).min(2).max(WB_MAX_POINTS),
});

const TextSchema = z.object({
  id,
  page,
  kind: z.literal("text"),
  x: coord,
  y: coord,
  /** $…$ で数式（LaTeX）を書ける */
  text: z.string().min(1).max(WB_MAX_TEXT),
  color,
  /** 文字の大きさ（論理座標） */
  size: z.number().min(10).max(160),
  /** 太字（無ければふつうの太さ。前からある文字にはこの欄が無い） */
  bold: z.boolean().optional(),
});

const ShapeSchema = z.object({
  id,
  page,
  kind: z.literal("shape"),
  shape: z.enum(["line", "arrow", "rect", "ellipse"]),
  x1: coord,
  y1: coord,
  x2: coord,
  y2: coord,
  color,
  width: z.number().min(1).max(60),
});

const size = z.number().finite().min(10).max(WB_WIDTH * 2);

const ImageSchema = z.object({
  id,
  page,
  kind: z.literal("image"),
  x: coord,
  y: coord,
  w: size,
  h: size,
  /** data URL。SVG は中にスクリプトを書けるので受け付けない */
  src: z
    .string()
    .max(WB_MAX_IMAGE_CHARS)
    .regex(/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/),
});

export const WbItemSchema = z.discriminatedUnion("kind", [StrokeSchema, TextSchema, ShapeSchema, ImageSchema]);
export type WbItem = z.infer<typeof WbItemSchema>;
export type WbStroke = z.infer<typeof StrokeSchema>;
export type WbText = z.infer<typeof TextSchema>;
export type WbShape = z.infer<typeof ShapeSchema>;
export type WbImage = z.infer<typeof ImageSchema>;

export const WbOpSchema = z.discriminatedUnion("op", [
  /** 物を置く */
  z.object({ op: z.literal("add"), item: WbItemSchema }),
  /** 物を差し替える（文字の書き直し・移動） */
  z.object({ op: z.literal("update"), item: WbItemSchema }),
  /** 画像の位置・大きさだけを変える（画像のデータを送り直さないため） */
  z.object({ op: z.literal("frame"), id, x: coord, y: coord, w: size, h: size }),
  /** 物を消す（消しゴム・元に戻す） */
  z.object({ op: z.literal("remove"), ids: z.array(id).min(1).max(WB_MAX_ITEMS) }),
  /** ページを全部消す */
  z.object({ op: z.literal("clear"), page }),
  /** ページを足す */
  z.object({ op: z.literal("addPage") }),
]);
export type WbOp = z.infer<typeof WbOpSchema>;

export interface WbBoard {
  pages: number;
  items: WbItem[];
}

export const emptyBoard = (): WbBoard => ({ pages: 1, items: [] });

/** 画像の枚数と data URL の長さの合計が上限に収まるか */
function imagesFit(items: WbItem[]): boolean {
  let count = 0;
  let total = 0;
  for (const i of items) {
    if (i.kind !== "image") continue;
    count++;
    total += i.src.length;
  }
  return count <= WB_MAX_IMAGES && total <= WB_MAX_IMAGE_TOTAL;
}

/**
 * 操作をボードに当てる。当てられない操作（上限を超える、無いページ）は null を返し、ボードは変えない。
 * サーバーと画面で同じ関数を使う（サーバーが正、画面は届いた操作を順に当てる）
 */
export function applyWbOp(board: WbBoard, op: WbOp): WbBoard | null {
  switch (op.op) {
    case "add": {
      if (op.item.page >= board.pages) return null;
      if (board.items.length >= WB_MAX_ITEMS) return null;
      if (board.items.some((i) => i.id === op.item.id)) return null;
      const items = [...board.items, op.item];
      if (op.item.kind === "image" && !imagesFit(items)) return null;
      return { ...board, items };
    }
    case "update": {
      const idx = board.items.findIndex((i) => i.id === op.item.id);
      if (idx < 0 || op.item.page >= board.pages) return null;
      const items = board.items.slice();
      items[idx] = op.item;
      if (op.item.kind === "image" && !imagesFit(items)) return null;
      return { ...board, items };
    }
    case "frame": {
      const idx = board.items.findIndex((i) => i.id === op.id);
      const cur = board.items[idx];
      if (!cur || cur.kind !== "image") return null;
      const items = board.items.slice();
      items[idx] = { ...cur, x: op.x, y: op.y, w: op.w, h: op.h };
      return { ...board, items };
    }
    case "remove": {
      const ids = new Set(op.ids);
      return { ...board, items: board.items.filter((i) => !ids.has(i.id)) };
    }
    case "clear":
      return { ...board, items: board.items.filter((i) => i.page !== op.page) };
    case "addPage":
      if (board.pages >= WB_MAX_PAGES) return null;
      return { ...board, pages: board.pages + 1 };
  }
}

/** 点 (px, py) と線分 (ax, ay)-(bx, by) の距離 */
export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** 消しゴム: 点 (x, y) の半径 r に触れる物か */
export function hitItem(item: WbItem, x: number, y: number, r: number, textBox?: { w: number; h: number }): boolean {
  switch (item.kind) {
    case "stroke": {
      const p = item.points;
      if (p.length === 2) return Math.hypot(p[0] - x, p[1] - y) <= r + item.width / 2;
      for (let i = 0; i + 3 < p.length; i += 2) {
        if (distToSegment(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= r + item.width / 2) return true;
      }
      return false;
    }
    case "shape": {
      const { x1, y1, x2, y2 } = item;
      const pad = r + item.width / 2;
      if (item.shape === "line" || item.shape === "arrow") return distToSegment(x, y, x1, y1, x2, y2) <= pad;
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const top = Math.min(y1, y2);
      const bottom = Math.max(y1, y2);
      if (item.shape === "rect") {
        const edges: [number, number, number, number][] = [
          [left, top, right, top],
          [right, top, right, bottom],
          [right, bottom, left, bottom],
          [left, bottom, left, top],
        ];
        return edges.some(([a, b, c, d]) => distToSegment(x, y, a, b, c, d) <= pad);
      }
      // 楕円: 中心からの正規化した距離が 1 の近く
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      const rx = Math.max(1, (right - left) / 2);
      const ry = Math.max(1, (bottom - top) / 2);
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
      return Math.abs(d - 1) * Math.min(rx, ry) <= pad;
    }
    case "image":
      return x >= item.x - r && x <= item.x + item.w + r && y >= item.y - r && y <= item.y + item.h + r;
    case "text": {
      const w = textBox?.w ?? item.size * Math.max(1, Math.min(item.text.length, 40)) * 0.6;
      const h = textBox?.h ?? item.size * 1.4 * (item.text.split("\n").length || 1);
      return x >= item.x - r && x <= item.x + w + r && y >= item.y - r && y <= item.y + h + r;
    }
  }
}
