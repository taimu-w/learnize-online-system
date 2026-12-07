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
  color: string;
  /** 静かに勉強する場所（入ると自動で「話さない」にする） */
  silent?: boolean;
}

export interface Obstacle extends Rect {
  kind: "desk" | "sofa" | "plant" | "wall" | "shelf" | "table";
}

export const ZONES: Zone[] = [
  { name: "自習スペース", x: 40, y: 40, w: 860, h: 560, color: "#e0f2fe" },
  { name: "もくもくエリア（話さない）", x: 40, y: 640, w: 520, h: 320, color: "#ede9fe", silent: true },
  { name: "ラウンジ", x: 940, y: 40, w: 620, h: 460, color: "#fef3c7" },
  { name: "ルームの入口", x: 940, y: 540, w: 620, h: 420, color: "#dcfce7" },
];

function desks(): Obstacle[] {
  const out: Obstacle[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      out.push({ kind: "desk", x: 110 + col * 200, y: 120 + row * 160, w: 120, h: 50 });
    }
  }
  for (let col = 0; col < 3; col++) out.push({ kind: "desk", x: 90 + col * 160, y: 740, w: 110, h: 46 });
  for (let col = 0; col < 3; col++) out.push({ kind: "desk", x: 90 + col * 160, y: 860, w: 110, h: 46 });
  return out;
}

export const OBSTACLES: Obstacle[] = [
  ...desks(),
  { kind: "sofa", x: 1000, y: 110, w: 200, h: 54 },
  { kind: "sofa", x: 1000, y: 330, w: 200, h: 54 },
  { kind: "table", x: 1040, y: 205, w: 120, h: 80 },
  { kind: "sofa", x: 1330, y: 110, w: 54, h: 200 },
  { kind: "plant", x: 1490, y: 60, w: 44, h: 44 },
  { kind: "plant", x: 1490, y: 430, w: 44, h: 44 },
  { kind: "shelf", x: 600, y: 660, w: 40, h: 280 },
  { kind: "plant", x: 860, y: 900, w: 44, h: 44 },
];

/** 入ったときに現れる場所（入口のまわり） */
export const SPAWN = { x: 760, y: 800 };

/** ルームの入口に並べる扉の場所（自分が入れるルームを順に置く） */
export function doorRect(index: number): Rect {
  const col = index % 3;
  const row = Math.floor(index / 3);
  return { x: 990 + col * 190, y: 620 + row * 160, w: 130, h: 90 };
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
