/**
 * 自習室（アバター空間）の地図。画面とサーバーで共通。
 * 32×32 のタイル（ドット絵では 16×16）を 72×46 並べた、上から見たゲームのような地図（2026-12-10 に 50×32 から広げた）。
 * 座標は論理座標（横 MAP_WIDTH × 縦 MAP_HEIGHT）。アバターの位置は足もと。
 */
export const TILE = 32;
export const COLS = 72;
export const ROWS = 46;
export const MAP_WIDTH = COLS * TILE;
export const MAP_HEIGHT = ROWS * TILE;
/** アバターの足もとの当たりの半径 */
export const AVATAR_RADIUS = 12;
/** この距離より近いと話せる */
export const TALK_RADIUS = 170;
/** 1秒に動ける距離 */
export const MOVE_SPEED = 210;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Floor = "wood" | "parquet" | "carpet" | "stone" | "grass" | "path" | "water";
export type Tile = Floor | "wall" | "hedge";

export interface Zone extends Rect {
  name: string;
  /** 静かに勉強する場所（入ると自動で「話さない」にする） */
  silent?: boolean;
  /** 名前の札を出す場所（タイル） */
  label: { tx: number; ty: number };
}

export type Dir = "down" | "up" | "left" | "right";

export type FurnitureKind =
  | "desk"
  | "chair"
  | "carrel"
  | "shelf"
  | "plant"
  | "bigPlant"
  | "sofa"
  | "armchair"
  | "coffeeTable"
  | "rug"
  | "counter"
  | "stool"
  | "vending"
  | "cafeTable"
  | "piano"
  | "tree"
  | "bench"
  | "flowerbed"
  | "lampPost"
  | "waterServer"
  | "bush"
  | "floorLamp"
  | "beanbag";

/** 家具（タイルの位置と大きさ）。座れる家具は dir の向きに座る */
export interface Furniture {
  kind: FurnitureKind;
  tx: number;
  ty: number;
  tw: number;
  th: number;
  dir?: Dir;
  /** 色や置くものの違い */
  variant?: number;
}

/** 壁にかけるもの（窓・ホワイトボードなど。壁の面のタイルに描く） */
export interface WallDecor {
  kind: "window" | "board" | "clock" | "tv" | "menu" | "poster" | "notice";
  tx: number;
  ty: number;
  tw: number;
  th: number;
}

// ───────── タイル ─────────

const rectT = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x: x0 * TILE, y: y0 * TILE, w: (x1 - x0 + 1) * TILE, h: (y1 - y0 + 1) * TILE });

function buildTiles(): Tile[] {
  const t: Tile[] = new Array<Tile>(COLS * ROWS).fill("wall");
  const fill = (x0: number, y0: number, x1: number, y1: number, f: Tile) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) t[y * COLS + x] = f;
  };
  fill(1, 3, 23, 17, "wood"); // 自習スペース
  fill(25, 3, 48, 14, "parquet"); // ラウンジ
  fill(1, 20, 15, 30, "carpet"); // もくもくエリア
  fill(17, 20, 23, 30, "stone"); // ろうか
  fill(25, 17, 48, 30, "grass"); // 中庭
  // 部屋と部屋の出入口
  fill(24, 8, 24, 10, "parquet"); // 自習スペース ↔ ラウンジ
  fill(5, 18, 7, 19, "carpet"); // 自習スペース ↔ もくもく
  fill(18, 18, 21, 19, "stone"); // 自習スペース ↔ ろうか
  fill(16, 24, 16, 26, "stone"); // もくもく ↔ ろうか
  fill(24, 22, 24, 25, "path"); // ろうか ↔ 中庭
  fill(33, 15, 36, 16, "parquet"); // ラウンジ ↔ 中庭
  // 中庭: 扉の前の石だたみと小道、池
  fill(25, 17, 48, 18, "path");
  fill(25, 23, 35, 24, "path");
  fill(34, 19, 35, 24, "path");
  fill(39, 24, 45, 28, "water");
  // 中庭の外側は生け垣
  fill(25, 31, 49, 32, "hedge");
  fill(49, 17, 49, 30, "hedge");
  // ───── 2026-12-10 に広げた部分 ─────
  fill(51, 3, 70, 14, "stone"); // 会議室フロア
  fill(51, 17, 70, 30, "wood"); // 図書室
  fill(1, 33, 34, 44, "wood"); // 大自習ホール
  fill(36, 33, 70, 44, "grass"); // テラス
  fill(49, 8, 50, 10, "stone"); // ラウンジ ↔ 会議室フロア
  fill(59, 15, 61, 16, "wood"); // 会議室フロア ↔ 図書室
  fill(49, 23, 50, 24, "path"); // 中庭 ↔ 図書室
  fill(7, 31, 8, 32, "carpet"); // もくもく ↔ 大自習ホール
  fill(19, 31, 21, 32, "stone"); // ろうか ↔ 大自習ホール
  fill(36, 29, 37, 32, "path"); // 中庭 ↔ テラス
  fill(35, 37, 35, 39, "wood"); // 大自習ホール ↔ テラス
  fill(60, 31, 62, 32, "path"); // 図書室 ↔ テラス
  // テラス: 小道と池、外側の生け垣
  fill(36, 33, 37, 36, "path");
  fill(36, 37, 70, 38, "path");
  fill(60, 33, 62, 36, "path");
  fill(48, 40, 54, 43, "water");
  fill(36, 45, 71, 45, "hedge");
  fill(71, 33, 71, 45, "hedge");
  return t;
}

export const TILES: Tile[] = buildTiles();

export function tileAt(tx: number, ty: number): Tile {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return "wall";
  return TILES[ty * COLS + tx]!;
}

export const isSolidTile = (t: Tile) => t === "wall" || t === "hedge" || t === "water";

export const ZONES: Zone[] = [
  { name: "自習スペース", ...rectT(1, 3, 23, 17), label: { tx: 12, ty: 3 } },
  { name: "ラウンジ", ...rectT(25, 3, 48, 14), label: { tx: 36, ty: 3 } },
  { name: "もくもくエリア（話さない）", ...rectT(1, 20, 15, 30), silent: true, label: { tx: 8, ty: 20 } },
  { name: "ろうか", ...rectT(17, 20, 23, 30), label: { tx: 20, ty: 22 } },
  { name: "中庭・ルームの入口", ...rectT(25, 17, 48, 30), label: { tx: 30, ty: 21 } },
  { name: "会議室フロア", ...rectT(51, 3, 70, 14), label: { tx: 60, ty: 13 } },
  { name: "図書室（話さない）", ...rectT(51, 17, 70, 30), silent: true, label: { tx: 60, ty: 19 } },
  { name: "大自習ホール", ...rectT(1, 33, 34, 44), label: { tx: 17, ty: 33 } },
  { name: "テラス", ...rectT(36, 33, 70, 44), label: { tx: 45, ty: 35 } },
];

// ───────── 家具 ─────────

function buildFurniture(): Furniture[] {
  const f: Furniture[] = [];
  const add = (kind: FurnitureKind, tx: number, ty: number, tw = 1, th = 1, dir?: Dir, variant = 0) => f.push({ kind, tx, ty, tw, th, dir, variant });

  // 自習スペース: 3×3 の机の島（机の上下にいす2つずつ）
  let v = 0;
  for (const ty of [6, 10, 14])
    for (const tx of [3, 9, 15]) {
      add("desk", tx, ty, 3, 1, undefined, v++);
      for (const cx of [tx, tx + 2]) {
        add("chair", cx, ty - 1, 1, 1, "down", 0);
        add("chair", cx, ty + 1, 1, 1, "up", 0);
      }
    }
  add("shelf", 19, 3, 2, 1, undefined, 0);
  add("shelf", 21, 3, 2, 1, undefined, 1);
  add("plant", 23, 3);
  add("bigPlant", 1, 3);
  add("waterServer", 23, 6);
  // 読書コーナー
  add("rug", 19, 12, 5, 4, undefined, 1);
  add("armchair", 19, 13, 1, 1, "right", 0);
  add("coffeeTable", 20, 13, 2, 1, undefined, 1);
  add("armchair", 22, 13, 1, 1, "left", 0);
  add("floorLamp", 23, 12);
  add("plant", 1, 17);
  add("plant", 23, 17);

  // ラウンジ
  add("rug", 27, 6, 9, 7, undefined, 0);
  add("sofa", 29, 6, 3, 1, "down", 0);
  add("coffeeTable", 29, 8, 3, 2, undefined, 0);
  add("sofa", 29, 11, 3, 1, "up", 0);
  add("armchair", 27, 9, 1, 1, "right", 1);
  add("armchair", 33, 9, 1, 1, "left", 1);
  add("vending", 38, 3, 1, 1, undefined, 0);
  add("vending", 39, 3, 1, 1, undefined, 1);
  add("counter", 41, 3, 7, 1);
  for (const x of [42, 44, 46]) add("stool", x, 4, 1, 1, "up");
  for (const [x, y] of [
    [38, 8],
    [42, 8],
    [38, 12],
    [42, 12],
  ] as const) {
    add("cafeTable", x, y);
    add("chair", x - 1, y, 1, 1, "right", 1);
    add("chair", x + 1, y, 1, 1, "left", 1);
  }
  add("piano", 46, 10, 2, 1);
  add("stool", 46, 11, 1, 1, "up");
  add("bigPlant", 48, 3);
  add("plant", 25, 14);
  add("plant", 48, 14);
  add("beanbag", 25, 4, 1, 1, "down", 0);
  add("beanbag", 26, 4, 1, 1, "down", 1);

  // もくもくエリア: 仕切りのある1人用の机
  for (const ty of [22, 27])
    for (const tx of [2, 4, 6, 8, 10, 12]) {
      add("carrel", tx, ty, 1, 1, undefined, (tx + ty) % 3);
      add("chair", tx, ty + 1, 1, 1, "up", 2);
    }
  add("shelf", 1, 20, 2, 1, undefined, 2);
  add("shelf", 12, 20, 2, 1, undefined, 3);
  add("rug", 2, 25, 11, 1, undefined, 2);
  add("plant", 15, 20);
  add("plant", 1, 30);
  add("floorLamp", 15, 30);
  add("beanbag", 13, 30, 1, 1, "up", 2);

  // ろうか
  add("rug", 18, 24, 5, 4, undefined, 3);
  add("plant", 17, 20);
  add("plant", 22, 20);
  add("plant", 17, 30);
  add("plant", 23, 30);

  // 中庭
  add("flowerbed", 26, 20, 4, 1, undefined, 0);
  add("flowerbed", 37, 20, 4, 1, undefined, 1);
  add("flowerbed", 43, 20, 4, 1, undefined, 2);
  add("bench", 40, 22, 3, 1, "down", 1);
  add("lampPost", 32, 21);
  add("lampPost", 37, 26);
  for (const [x, y] of [
    [26, 28],
    [30, 29],
    [35, 29],
    [47, 23],
    [47, 28],
  ] as const)
    add("tree", x, y);
  add("bush", 25, 30);
  add("bush", 33, 30);
  add("bush", 46, 30);
  add("bush", 48, 19);

  // ───── 会議室フロア（上の壁に会議室の扉が並ぶ） ─────
  for (const x of [54, 57, 60, 63, 66, 69]) add("plant", x, 3);
  add("bigPlant", 51, 3);
  add("rug", 53, 7, 14, 4, undefined, 1);
  add("sofa", 55, 7, 3, 1, "down", 1);
  add("coffeeTable", 55, 8, 3, 1, undefined, 1);
  add("sofa", 55, 9, 3, 1, "up", 1);
  add("sofa", 62, 7, 3, 1, "down", 0);
  add("coffeeTable", 62, 8, 3, 1, undefined, 0);
  add("sofa", 62, 9, 3, 1, "up", 0);
  add("waterServer", 70, 6);
  add("vending", 70, 9, 1, 1, undefined, 1);
  add("plant", 51, 14);
  add("plant", 70, 14);
  add("bench", 52, 12, 3, 1, "down", 1);
  add("bench", 65, 12, 3, 1, "down", 0);

  // ───── 図書室（話さない） ─────
  for (const x of [51, 53, 55, 57]) add("shelf", x, 17, 2, 1, undefined, x % 4);
  for (const x of [63, 65, 67, 69]) add("shelf", x, 17, 2, 1, undefined, (x + 1) % 4);
  for (const ty of [21, 27])
    for (const tx of [53, 58, 63]) {
      add("desk", tx, ty, 3, 1, undefined, v++);
      for (const cx of [tx, tx + 2]) {
        add("chair", cx, ty - 1, 1, 1, "down", 0);
        add("chair", cx, ty + 1, 1, 1, "up", 0);
      }
    }
  add("rug", 67, 22, 4, 5, undefined, 2);
  add("armchair", 68, 23, 1, 1, "down", 1);
  add("armchair", 68, 25, 1, 1, "up", 1);
  add("floorLamp", 70, 22);
  add("bigPlant", 51, 30);
  add("bigPlant", 70, 30);
  add("plant", 57, 30);

  // ───── 大自習ホール ─────
  for (const ty of [36, 41])
    for (const tx of [3, 10, 24, 30]) {
      add("desk", tx, ty, 3, 1, undefined, v++);
      for (const cx of [tx, tx + 2]) {
        add("chair", cx, ty - 1, 1, 1, "down", 0);
        add("chair", cx, ty + 1, 1, 1, "up", 0);
      }
    }
  add("rug", 15, 35, 7, 7, undefined, 0);
  add("beanbag", 16, 36, 1, 1, "down", 0);
  add("beanbag", 18, 36, 1, 1, "down", 1);
  add("beanbag", 20, 36, 1, 1, "down", 2);
  add("coffeeTable", 17, 38, 3, 1, undefined, 1);
  add("beanbag", 16, 40, 1, 1, "up", 1);
  add("beanbag", 18, 40, 1, 1, "up", 2);
  add("beanbag", 20, 40, 1, 1, "up", 0);
  add("shelf", 1, 33, 2, 1, undefined, 1);
  add("shelf", 31, 33, 2, 1, undefined, 2);
  add("bigPlant", 1, 44);
  add("bigPlant", 34, 44);
  add("plant", 13, 44);
  add("plant", 23, 44);
  add("waterServer", 34, 33);

  // ───── テラス ─────
  for (const [x, y] of [
    [40, 34],
    [44, 34],
    [40, 41],
    [44, 41],
  ] as const) {
    add("cafeTable", x, y);
    add("chair", x - 1, y, 1, 1, "right", 1);
    add("chair", x + 1, y, 1, 1, "left", 1);
  }
  add("flowerbed", 50, 34, 4, 1, undefined, 0);
  add("flowerbed", 64, 34, 4, 1, undefined, 2);
  add("bench", 56, 40, 3, 1, "down", 0);
  add("bench", 64, 41, 3, 1, "up", 1);
  add("lampPost", 47, 36);
  add("lampPost", 58, 36);
  add("lampPost", 66, 39);
  for (const [x, y] of [
    [38, 44],
    [46, 44],
    [57, 44],
    [69, 33],
    [69, 43],
  ] as const)
    add("tree", x, y);
  add("bush", 36, 44);
  add("bush", 63, 44);
  add("bush", 70, 36);
  return f;
}

export const FURNITURE: Furniture[] = buildFurniture();

export const WALL_DECOR: WallDecor[] = [
  { kind: "window", tx: 2, ty: 1, tw: 2, th: 2 },
  { kind: "window", tx: 5, ty: 1, tw: 2, th: 2 },
  { kind: "board", tx: 9, ty: 1, tw: 4, th: 2 },
  { kind: "clock", tx: 14, ty: 1, tw: 1, th: 1 },
  { kind: "window", tx: 16, ty: 1, tw: 2, th: 2 },
  { kind: "window", tx: 26, ty: 1, tw: 2, th: 2 },
  { kind: "tv", tx: 29, ty: 1, tw: 3, th: 2 },
  { kind: "window", tx: 34, ty: 1, tw: 2, th: 2 },
  { kind: "menu", tx: 42, ty: 1, tw: 3, th: 2 },
  { kind: "poster", tx: 8, ty: 18, tw: 3, th: 2 },
  { kind: "notice", tx: 22, ty: 18, tw: 2, th: 2 },
  { kind: "window", tx: 52, ty: 15, tw: 2, th: 2 },
  { kind: "window", tx: 56, ty: 15, tw: 2, th: 2 },
  { kind: "window", tx: 64, ty: 15, tw: 2, th: 2 },
  { kind: "window", tx: 68, ty: 15, tw: 2, th: 2 },
  { kind: "window", tx: 3, ty: 31, tw: 2, th: 2 },
  { kind: "board", tx: 11, ty: 31, tw: 4, th: 2 },
  { kind: "clock", tx: 17, ty: 31, tw: 1, th: 1 },
  { kind: "window", tx: 24, ty: 31, tw: 2, th: 2 },
  { kind: "window", tx: 28, ty: 31, tw: 2, th: 2 },
];

/** 家具のうち、ぶつかる部分（論理座標）。座る家具・じゅうたんはぶつからない */
export function solidOf(f: Furniture): Rect | null {
  const x = f.tx * TILE;
  const y = f.ty * TILE;
  const w = f.tw * TILE;
  const h = f.th * TILE;
  switch (f.kind) {
    case "desk":
    case "coffeeTable":
      return { x: x + 2, y: y + 4, w: w - 4, h: h - 8 };
    case "carrel":
    case "counter":
    case "shelf":
    case "vending":
    case "piano":
    case "waterServer":
      return { x, y, w, h };
    case "cafeTable":
    case "plant":
    case "bigPlant":
    case "bush":
    case "flowerbed":
      return { x: x + 4, y: y + 4, w: w - 8, h: h - 8 };
    case "tree":
      return { x: x + 6, y: y + 6, w: 20, h: 22 };
    case "lampPost":
    case "floorLamp":
      return { x: x + 10, y: y + 14, w: 12, h: 14 };
    default:
      return null;
  }
}

/** 座れる場所（足もとの位置と向き） */
export interface Seat {
  x: number;
  y: number;
  dir: Dir;
}

function buildSeats(): Seat[] {
  const out: Seat[] = [];
  for (const f of FURNITURE) {
    if (!["chair", "stool", "sofa", "armchair", "bench", "beanbag"].includes(f.kind)) continue;
    for (let i = 0; i < f.tw; i++) out.push({ x: (f.tx + i) * TILE + TILE / 2, y: f.ty * TILE + TILE / 2, dir: f.dir ?? "down" });
  }
  return out;
}
export const SEATS: Seat[] = buildSeats();

/** 足もとがこの距離より近いと、止まったときに座る */
export const SEAT_SNAP = 11;

export function seatAt(x: number, y: number): Seat | null {
  let best: Seat | null = null;
  let bd = SEAT_SNAP;
  for (const s of SEATS) {
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

// ───────── ぶつかるもの ─────────

/** ぶつかるもの（壁・生け垣・池・家具） */
export interface Obstacle extends Rect {
  kind: string;
}

function buildObstacles(): Obstacle[] {
  const out: Obstacle[] = [];
  // 同じ行で続くタイルはまとめる
  for (let ty = 0; ty < ROWS; ty++) {
    let start = -1;
    for (let tx = 0; tx <= COLS; tx++) {
      const solid = tx < COLS && isSolidTile(tileAt(tx, ty));
      if (solid && start < 0) start = tx;
      if (!solid && start >= 0) {
        out.push({ kind: "wall", x: start * TILE, y: ty * TILE, w: (tx - start) * TILE, h: TILE });
        start = -1;
      }
    }
  }
  for (const f of FURNITURE) {
    const r = solidOf(f);
    if (r) out.push({ kind: f.kind, ...r });
  }
  return out;
}

export const OBSTACLES: Obstacle[] = buildObstacles();

/** 入ったときに現れる場所（ろうかのまんなか） */
export const SPAWN = { x: 20 * TILE + TILE / 2, y: 25 * TILE + TILE / 2 };

/** 中庭の扉の並び（ラウンジの下の壁。左に3つ、右に3つ） */
export const DOOR_SLOTS = [25, 28, 31, 38, 41, 44];
/** 扉の壁のいちばん下のタイルの行 */
export const DOOR_WALL_ROW = 16;

/** 扉の前の、立つと「ルームに入りますか？」と聞く場所 */
export function doorRect(index: number): Rect {
  const tx = DOOR_SLOTS[index % DOOR_SLOTS.length]!;
  return { x: tx * TILE + 4, y: (DOOR_WALL_ROW + 1) * TILE + 2, w: 2 * TILE - 8, h: 26 };
}

/**
 * 会議室（2026-12-10、ユーザーの指示: 下のボタンではなく、地図の上の会議室へ行って入る）。
 * 会議室フロアの上の壁に扉が並ぶ。扉の前に立つと、その会議室を使う・入る画面が出る
 */
export const MEETING_DOOR_SLOTS = [52, 55, 58, 61, 64, 67];
/** 会議室の扉の壁のいちばん下のタイルの行 */
export const MEETING_WALL_ROW = 2;
/** 会議室の数（地図の扉の数） */
export const MEETING_ROOM_COUNT = MEETING_DOOR_SLOTS.length;
/** 会議室の名前（番号は 1 から） */
export const meetingRoomLabel = (slot: number) => `会議室${"ABCDEFGHIJ"[slot - 1] ?? slot}`;

/** 会議室の扉の前の、立つと会議室の画面が出る場所（slot は 1 から） */
export function meetingDoorRect(slot: number): Rect {
  const tx = MEETING_DOOR_SLOTS[slot - 1]!;
  return { x: tx * TILE + 4, y: (MEETING_WALL_ROW + 1) * TILE + 2, w: 2 * TILE - 8, h: 26 };
}

export function clampToMap(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.min(MAP_WIDTH - AVATAR_RADIUS, Math.max(AVATAR_RADIUS, x)),
    y: Math.min(MAP_HEIGHT - AVATAR_RADIUS, Math.max(AVATAR_RADIUS, y)),
  };
}

/** 円（アバター）と四角がぶつかるか */
export function circleHitsRect(cx: number, cy: number, r: number, rect: Rect): boolean {
  const nx = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const ny = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  return (cx - nx) ** 2 + (cy - ny) ** 2 < r * r;
}

export function blocked(x: number, y: number): boolean {
  return OBSTACLES.some((o) => circleHitsRect(x, y, AVATAR_RADIUS, o));
}

/** (x, y) から (tx, ty) へ dt 秒だけ進んだ位置。障害物に当たったら滑るように避ける */
export function stepToward(x: number, y: number, tx: number, ty: number, dt: number): { x: number; y: number } {
  const dx = tx - x;
  const dy = ty - y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return { x, y };
  const step = Math.min(dist, MOVE_SPEED * dt);
  const nx = x + (dx / dist) * step;
  const ny = y + (dy / dist) * step;
  const c = clampToMap(nx, ny);
  if (!blocked(c.x, c.y)) return c;
  // 横だけ・縦だけ動いてみる（壁に沿って滑る）
  const cx = clampToMap(nx, y);
  if (!blocked(cx.x, cx.y)) return cx;
  const cy = clampToMap(x, ny);
  if (!blocked(cy.x, cy.y)) return cy;
  return { x, y };
}

export function zoneAt(x: number, y: number): Zone | null {
  return ZONES.find((z) => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) ?? null;
}

// ───────── 道を探す（クリックした場所まで、壁や家具をよけて歩く） ─────────

const CELL = 16;
const GC = Math.ceil(MAP_WIDTH / CELL);
const GR = Math.ceil(MAP_HEIGHT / CELL);
let freeGrid: Uint8Array | null = null;

function grid(): Uint8Array {
  if (freeGrid) return freeGrid;
  const g = new Uint8Array(GC * GR);
  for (let r = 0; r < GR; r++)
    for (let c = 0; c < GC; c++) {
      const x = c * CELL + CELL / 2;
      const y = r * CELL + CELL / 2;
      const p = clampToMap(x, y);
      g[r * GC + c] = p.x === x && p.y === y && !blocked(x, y) ? 1 : 0;
    }
  freeGrid = g;
  return g;
}

/** 2点の間をまっすぐ歩けるか（途中で何にもぶつからない） */
export function straightPath(x1: number, y1: number, x2: number, y2: number): boolean {
  const d = Math.hypot(x2 - x1, y2 - y1);
  const n = Math.max(1, Math.ceil(d / 6));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (blocked(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
  }
  return true;
}

/** 小さい順に取り出せる入れ物（A* の候補） */
class MinHeap {
  private a: { i: number; f: number }[] = [];
  get size() {
    return this.a.length;
  }
  push(v: { i: number; f: number }) {
    const a = this.a;
    a.push(v);
    let k = a.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (a[p]!.f <= a[k]!.f) break;
      [a[p], a[k]] = [a[k]!, a[p]!];
      k = p;
    }
  }
  pop(): { i: number; f: number } {
    const a = this.a;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < a.length && a[l]!.f < a[m]!.f) m = l;
        if (r < a.length && a[r]!.f < a[m]!.f) m = r;
        if (m === k) break;
        [a[m], a[k]] = [a[k]!, a[m]!];
        k = m;
      }
    }
    return top;
  }
}

/**
 * (sx, sy) から (tx, ty) までの道（通る点の並び。最後が着く場所）。
 * 着く場所がふさがっていれば、近くの通れる場所にする。道が無ければ空
 */
export function findPath(sx: number, sy: number, tx: number, ty: number): { x: number; y: number }[] {
  const t0 = clampToMap(tx, ty);
  if (!blocked(t0.x, t0.y) && straightPath(sx, sy, t0.x, t0.y)) return [t0];
  const g = grid();
  const cell = (x: number, y: number) => [Math.min(GC - 1, Math.max(0, Math.floor(x / CELL))), Math.min(GR - 1, Math.max(0, Math.floor(y / CELL)))] as const;
  const nearestFree = (c: number, r: number) => {
    if (g[r * GC + c]) return r * GC + c;
    for (let rad = 1; rad < 14; rad++) {
      let best = -1;
      let bd = Infinity;
      for (let dr = -rad; dr <= rad; dr++)
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
          const rr = r + dr;
          const cc = c + dc;
          if (rr >= 0 && rr < GR && cc >= 0 && cc < GC && g[rr * GC + cc] && dr * dr + dc * dc < bd) {
            bd = dr * dr + dc * dc;
            best = rr * GC + cc;
          }
        }
      if (best >= 0) return best;
    }
    return -1;
  };
  const [sc, sr] = cell(sx, sy);
  const [tc, tr] = cell(t0.x, t0.y);
  const start = nearestFree(sc, sr);
  const goal = nearestFree(tc, tr);
  if (start < 0 || goal < 0) return [];
  // A*（8方向）
  const gScore = new Float64Array(GC * GR).fill(Infinity);
  const from = new Int32Array(GC * GR).fill(-1);
  const closed = new Uint8Array(GC * GR);
  const gx = goal % GC;
  const gy = Math.floor(goal / GC);
  const h = (i: number) => Math.hypot((i % GC) - gx, Math.floor(i / GC) - gy);
  const open = new MinHeap();
  open.push({ i: start, f: h(start) });
  gScore[start] = 0;
  let found = start === goal;
  while (open.size && !found) {
    const { i } = open.pop();
    if (i === goal) {
      found = true;
      break;
    }
    if (closed[i]) continue;
    closed[i] = 1;
    const c = i % GC;
    const r = Math.floor(i / GC);
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const cc = c + dc;
        const rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= GC || rr >= GR) continue;
        const j = rr * GC + cc;
        if (!g[j] || closed[j]) continue;
        // 斜めは、角を削らないときだけ
        if (dr && dc && (!g[r * GC + cc] || !g[rr * GC + c])) continue;
        const ng = gScore[i]! + (dr && dc ? Math.SQRT2 : 1);
        if (ng < gScore[j]!) {
          gScore[j] = ng;
          from[j] = i;
          open.push({ i: j, f: ng + h(j) });
        }
      }
  }
  if (!found) return [];
  const cells: { x: number; y: number }[] = [];
  for (let i = goal; i !== -1 && i !== start; i = from[i]!) cells.push({ x: (i % GC) * CELL + CELL / 2, y: Math.floor(i / GC) * CELL + CELL / 2 });
  cells.reverse();
  // 着く場所は、通れるならクリックした場所そのもの
  if (!blocked(t0.x, t0.y)) cells.push(t0);
  if (cells.length === 0) return [];
  // まっすぐ行ける点は飛ばす（なめらかに歩く）
  const out: { x: number; y: number }[] = [];
  let cx = sx;
  let cy = sy;
  let k = 0;
  while (k < cells.length) {
    let far = k;
    for (let m = cells.length - 1; m > k; m--)
      if (straightPath(cx, cy, cells[m]!.x, cells[m]!.y)) {
        far = m;
        break;
      }
    out.push(cells[far]!);
    cx = cells[far]!.x;
    cy = cells[far]!.y;
    k = far + 1;
  }
  return out;
}
