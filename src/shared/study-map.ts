/**
 * 自習室（アバター空間）の地図。画面とサーバーで共通。
 * 座標は論理座標（横 MAP_WIDTH × 縦 MAP_HEIGHT）。
 */
export const MAP_WIDTH = 1600;
export const MAP_HEIGHT = 1000;
/** アバターの半径 */
export const AVATAR_RADIUS = 22;
/** この距離より近いと話せる */
export const TALK_RADIUS = 170;
/** 1秒に動ける距離 */
export const MOVE_SPEED = 320;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Zone extends Rect {
  name: string;
  /** 床の模様 */
  floor: "tile" | "carpet" | "wood" | "garden" | "hall";
  color: string;
  /** 静かに勉強する場所（入ると自動で「話さない」にする） */
  silent?: boolean;
}

/** ぶつかるもの（家具・壁） */
export interface Obstacle extends Rect {
  kind: "wall" | "desk" | "carrel" | "sofa" | "sofaV" | "table" | "cafeTable" | "counter" | "shelf" | "plant" | "vending" | "bench" | "piano" | "aquarium";
}

/** 飾り（ぶつからない） */
export interface Decor extends Rect {
  kind: "chair" | "chairUp" | "rug" | "lamp" | "window" | "clock" | "board" | "poster" | "cushion" | "sign" | "flowers";
  color?: string;
  text?: string;
}

/** 部屋の外側の壁の厚さ（上は窓のある壁） */
export const TOP_WALL = 64;
export const SIDE_WALL = 20;

export const ZONES: Zone[] = [
  { name: "自習スペース", x: SIDE_WALL, y: TOP_WALL, w: 885, h: 541, floor: "tile", color: "#eaf4fb" },
  { name: "もくもくエリア（話さない）", x: SIDE_WALL, y: 625, w: 545, h: 355, floor: "carpet", color: "#ece7fb", silent: true },
  { name: "ろうか", x: 585, y: 625, w: 320, h: 355, floor: "hall", color: "#f1ece4" },
  { name: "ラウンジ", x: 925, y: TOP_WALL, w: 655, h: 441, floor: "wood", color: "#f5e3c8" },
  { name: "ルームの入口", x: 925, y: 525, w: 655, h: 455, floor: "garden", color: "#e3f4df" },
];

/** 部屋の間の壁（すきまが通り道） */
function walls(): Obstacle[] {
  const w = (x: number, y: number, ww: number, h: number): Obstacle => ({ kind: "wall", x, y, w: ww, h });
  return [
    // 自習スペース | ラウンジ（すきま y 250〜390）
    w(905, TOP_WALL, 20, 186),
    w(905, 390, 20, 215),
    // 自習スペース | もくもく・ろうか（すきま x 240〜370 と 650〜840）
    w(SIDE_WALL, 605, 220, 20),
    w(370, 605, 280, 20),
    w(840, 605, 85, 20),
    // ラウンジ | ルームの入口（すきま x 1170〜1330）
    w(925, 505, 245, 20),
    w(1330, 505, MAP_WIDTH - SIDE_WALL - 1330, 20),
    // もくもく | ろうか（すきま y 740〜880）
    w(565, 625, 20, 115),
    w(565, 880, 20, MAP_HEIGHT - SIDE_WALL - 880),
    // ろうか | ルームの入口（すきま y 690〜900）
    w(905, 625, 20, 65),
    w(905, 900, 20, MAP_HEIGHT - SIDE_WALL - 900),
  ];
}

function studyFurniture(): Obstacle[] {
  const out: Obstacle[] = [];
  // 2人がけの机を 3列 × 3行
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) out.push({ kind: "desk", x: 90 + col * 260, y: 150 + row * 150, w: 150, h: 54 });
  }
  out.push({ kind: "shelf", x: 40, y: TOP_WALL + 4, w: 190, h: 34 });
  out.push({ kind: "shelf", x: 660, y: TOP_WALL + 4, w: 190, h: 34 });
  out.push({ kind: "plant", x: 34, y: 540, w: 44, h: 44 });
  out.push({ kind: "plant", x: 846, y: 540, w: 44, h: 44 });
  return out;
}

function quietFurniture(): Obstacle[] {
  const out: Obstacle[] = [];
  // ひとり用の机（仕切り付き）
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) out.push({ kind: "carrel", x: 60 + col * 120, y: 690 + row * 140, w: 90, h: 50 });
  }
  out.push({ kind: "shelf", x: 40, y: 935, w: 200, h: 30 });
  out.push({ kind: "plant", x: 500, y: 920, w: 44, h: 44 });
  return out;
}

function loungeFurniture(): Obstacle[] {
  return [
    // ソファとローテーブル（ラグの上）
    { kind: "sofa", x: 990, y: 130, w: 210, h: 56 },
    { kind: "table", x: 1035, y: 225, w: 120, h: 66 },
    { kind: "sofa", x: 990, y: 330, w: 210, h: 56 },
    { kind: "sofaV", x: 1225, y: 195, w: 56, h: 130 },
    // カフェのカウンター
    { kind: "counter", x: 1360, y: TOP_WALL + 4, w: 200, h: 50 },
    { kind: "vending", x: 1310, y: TOP_WALL + 4, w: 44, h: 54 },
    // 丸テーブル
    { kind: "cafeTable", x: 1370, y: 210, w: 60, h: 60 },
    { kind: "cafeTable", x: 1470, y: 320, w: 60, h: 60 },
    { kind: "plant", x: 940, y: 445, w: 44, h: 44 },
    { kind: "plant", x: 1525, y: 445, w: 44, h: 44 },
    { kind: "piano", x: 1380, y: 410, w: 110, h: 50 },
  ];
}

function entranceFurniture(): Obstacle[] {
  return [
    { kind: "bench", x: 1000, y: 930, w: 150, h: 34 },
    { kind: "bench", x: 1380, y: 930, w: 150, h: 34 },
    { kind: "plant", x: 940, y: 860, w: 44, h: 44 },
    { kind: "plant", x: 1525, y: 545, w: 44, h: 44 },
    { kind: "aquarium", x: 1230, y: 935, w: 110, h: 34 },
  ];
}

export const OBSTACLES: Obstacle[] = [...walls(), ...studyFurniture(), ...quietFurniture(), ...loungeFurniture(), ...entranceFurniture()];

function decorations(): Decor[] {
  const out: Decor[] = [];
  // 窓（上の壁）
  for (const x of [270, 420, 1000, 1150]) out.push({ kind: "window", x, y: 8, w: 110, h: 44 });
  out.push({ kind: "clock", x: 575, y: 12, w: 40, h: 40 });
  out.push({ kind: "board", x: 1235, y: 10, w: 60, h: 44, text: "MENU" });
  // 自習スペースの椅子（机の手前と奥）
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 90 + col * 260;
      const y = 150 + row * 150;
      out.push({ kind: "chairUp", x: x + 22, y: y - 30, w: 36, h: 30 });
      out.push({ kind: "chairUp", x: x + 92, y: y - 30, w: 36, h: 30 });
      out.push({ kind: "chair", x: x + 22, y: y + 56, w: 36, h: 30 });
      out.push({ kind: "chair", x: x + 92, y: y + 56, w: 36, h: 30 });
    }
  }
  // もくもくエリア: 机の手前の椅子とスタンド
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      out.push({ kind: "chair", x: 87 + col * 120, y: 742 + row * 140, w: 36, h: 30 });
    }
  }
  out.push({ kind: "poster", x: 300, y: 940, w: 120, h: 30, text: "しずかに 🤫" });
  // ラウンジ
  out.push({ kind: "rug", x: 960, y: 110, w: 340, h: 300, color: "#f9a8d4" });
  out.push({ kind: "cushion", x: 1010, y: 140, w: 34, h: 30, color: "#fde68a" });
  out.push({ kind: "cushion", x: 1150, y: 340, w: 34, h: 30, color: "#a5f3fc" });
  for (const [x, y] of [
    [1335, 225],
    [1440, 225],
    [1435, 335],
    [1540, 335],
  ] as const)
    out.push({ kind: "chair", x, y, w: 30, h: 28 });
  out.push({ kind: "lamp", x: 1290, y: 120, w: 30, h: 30 });
  // ルームの入口
  out.push({ kind: "sign", x: 1150, y: 545, w: 200, h: 40, text: "ルームの入口" });
  out.push({ kind: "flowers", x: 1000, y: 880, w: 140, h: 30 });
  out.push({ kind: "flowers", x: 1390, y: 880, w: 140, h: 30 });
  // ろうか
  out.push({ kind: "rug", x: 640, y: 700, w: 200, h: 200, color: "#c7d2fe" });
  out.push({ kind: "sign", x: 640, y: 645, w: 200, h: 36, text: "ようこそ 自習室へ" });
  return out;
}

export const DECOR: Decor[] = decorations();

/** 入ったときに現れる場所（入口のまわり） */
export const SPAWN = { x: 740, y: 820 };

/** ルームの入口に並べる扉の場所（自分が入れるルームを順に置く） */
export function doorRect(index: number): Rect {
  const col = index % 3;
  const row = Math.floor(index / 3);
  return { x: 990 + col * 190, y: 620 + row * 140, w: 130, h: 96 };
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

const CELL = 20;
const COLS = Math.ceil(MAP_WIDTH / CELL);
const ROWS = Math.ceil(MAP_HEIGHT / CELL);
let freeGrid: Uint8Array | null = null;

function grid(): Uint8Array {
  if (freeGrid) return freeGrid;
  const g = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const x = c * CELL + CELL / 2;
      const y = r * CELL + CELL / 2;
      const p = clampToMap(x, y);
      g[r * COLS + c] = p.x === x && p.y === y && !blocked(x, y) ? 1 : 0;
    }
  freeGrid = g;
  return g;
}

/** 2点の間をまっすぐ歩けるか（途中で何にもぶつからない） */
export function straightPath(x1: number, y1: number, x2: number, y2: number): boolean {
  const d = Math.hypot(x2 - x1, y2 - y1);
  const n = Math.max(1, Math.ceil(d / 8));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (blocked(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
  }
  return true;
}

/**
 * (sx, sy) から (tx, ty) までの道（通る点の並び。最後が着く場所）。
 * 着く場所がふさがっていれば、近くの通れる場所にする。道が無ければ空
 */
export function findPath(sx: number, sy: number, tx: number, ty: number): { x: number; y: number }[] {
  const t0 = clampToMap(tx, ty);
  if (straightPath(sx, sy, t0.x, t0.y)) return [t0];
  const g = grid();
  const cell = (x: number, y: number) => [Math.min(COLS - 1, Math.max(0, Math.floor(x / CELL))), Math.min(ROWS - 1, Math.max(0, Math.floor(y / CELL)))] as const;
  const nearestFree = (c: number, r: number) => {
    if (g[r * COLS + c]) return r * COLS + c;
    for (let rad = 1; rad < 12; rad++)
      for (let dr = -rad; dr <= rad; dr++)
        for (let dc = -rad; dc <= rad; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS && g[rr * COLS + cc]) return rr * COLS + cc;
        }
    return -1;
  };
  const [sc, sr] = cell(sx, sy);
  const [tc, tr] = cell(t0.x, t0.y);
  const start = nearestFree(sc, sr);
  const goal = nearestFree(tc, tr);
  if (start < 0 || goal < 0) return [];
  // A*（8方向）
  const gScore = new Float64Array(COLS * ROWS).fill(Infinity);
  const from = new Int32Array(COLS * ROWS).fill(-1);
  const closed = new Uint8Array(COLS * ROWS);
  const h = (i: number) => Math.hypot((i % COLS) - (goal % COLS), Math.floor(i / COLS) - Math.floor(goal / COLS));
  const open: { i: number; f: number }[] = [{ i: start, f: h(start) }];
  gScore[start] = 0;
  while (open.length) {
    let bi = 0;
    for (let k = 1; k < open.length; k++) if (open[k]!.f < open[bi]!.f) bi = k;
    const { i } = open.splice(bi, 1)[0]!;
    if (i === goal) break;
    if (closed[i]) continue;
    closed[i] = 1;
    const c = i % COLS;
    const r = Math.floor(i / COLS);
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const cc = c + dc;
        const rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= COLS || rr >= ROWS) continue;
        const j = rr * COLS + cc;
        if (!g[j] || closed[j]) continue;
        // 斜めは、角を削らないときだけ
        if (dr && dc && (!g[r * COLS + cc] || !g[rr * COLS + c])) continue;
        const ng = gScore[i]! + (dr && dc ? Math.SQRT2 : 1);
        if (ng < gScore[j]!) {
          gScore[j] = ng;
          from[j] = i;
          open.push({ i: j, f: ng + h(j) });
        }
      }
  }
  if (from[goal] === -1 && goal !== start) return [];
  const cells: { x: number; y: number }[] = [];
  for (let i = goal; i !== -1 && i !== start; i = from[i]!) cells.push({ x: (i % COLS) * CELL + CELL / 2, y: Math.floor(i / COLS) * CELL + CELL / 2 });
  cells.reverse();
  // 着く場所は、通れるならクリックした場所そのもの
  if (!blocked(t0.x, t0.y)) cells.push(t0);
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
