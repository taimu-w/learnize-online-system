/**
 * 自習室の動き（毎フレームの位置の計算、クリックした場所、扉、声の大きさ）。React にも canvas にも依存しない。
 */
import { findPath, MAP_HEIGHT, MAP_WIDTH, MEETING_ROOM_COUNT, meetingDoorRect, SEATS, stepToward, TALK_RADIUS } from "../../shared/study-map";
import { dirOf } from "../room/pixel-world";
import type { Avatar, DoorRect, SceneView, SelfPos } from "./scene";

/** 動かすのに使うキー（矢印キーと WASD） */
export const MOVE_KEYS = ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"];

/**
 * 自分を1フレーム分動かす。キーが押されていればその向きへ、なければクリックした場所への道を順にたどる。
 * selfAvatar（地図の上の自分）の歩き・向きもいっしょに直す
 */
export function moveSelf(self: SelfPos, keys: Set<string>, dt: number, selfAvatar: Avatar | undefined) {
  let vx = 0;
  let vy = 0;
  if (keys.has("arrowleft") || keys.has("a")) vx -= 1;
  if (keys.has("arrowright") || keys.has("d")) vx += 1;
  if (keys.has("arrowup") || keys.has("w")) vy -= 1;
  if (keys.has("arrowdown") || keys.has("s")) vy += 1;
  if (vx || vy) {
    self.path = [];
    self.tx = self.x + vx * 60;
    self.ty = self.y + vy * 60;
  } else if (self.path.length > 0) {
    const wp = self.path[0]!;
    if (Math.hypot(wp.x - self.x, wp.y - self.y) < 3) self.path.shift();
    const next = self.path[0];
    if (next) {
      self.tx = next.x;
      self.ty = next.y;
    }
  }
  const n = stepToward(self.x, self.y, self.tx, self.ty, dt);
  // 壁などで進めなくなったら止まる
  if (n.x === self.x && n.y === self.y && !(vx || vy)) {
    self.tx = self.x;
    self.ty = self.y;
    self.path = [];
  }
  if (selfAvatar) {
    const moved = Math.hypot(n.x - self.x, n.y - self.y);
    selfAvatar.walking = moved > 0.2;
    selfAvatar.dist += moved;
    selfAvatar.dir = dirOf(n.x - self.x, n.y - self.y, selfAvatar.dir);
  }
  self.x = n.x;
  self.y = n.y;
}

/** ほかの人を、サーバーから届いた位置へなめらかに近づける。自分は自分の位置に合わせる */
export function easeOthers(avatars: Map<string, Avatar>, selfId: string, self: SelfPos, dt: number) {
  for (const a of avatars.values()) {
    if (a.peer.id === selfId) {
      a.dx = self.x;
      a.dy = self.y;
      continue;
    }
    const tx = a.peer.x ?? a.dx;
    const ty = a.peer.y ?? a.dy;
    const mx = (tx - a.dx) * Math.min(1, dt * 10);
    const my = (ty - a.dy) * Math.min(1, dt * 10);
    a.dx += mx;
    a.dy += my;
    a.walking = Math.hypot(tx - a.dx, ty - a.dy) > 2;
    a.dist += Math.hypot(mx, my);
    if (a.walking) a.dir = dirOf(mx, my, a.dir);
  }
}

/** いま立っている扉（無ければ undefined） */
export const doorAt = (doorRects: DoorRect[], x: number, y: number) =>
  doorRects.find(({ r }) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);

/** 会議室の扉の前に立っていれば、その会議室の番号（1から）。いなければ null */
export function meetingSlotAt(x: number, y: number): number | null {
  for (let slot = 1; slot <= MEETING_ROOM_COUNT; slot++) {
    const r = meetingDoorRect(slot);
    if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return slot;
  }
  return null;
}

/** 画面のクリック・タップした場所（canvas の中の px）を、地図の座標に直す。小さな地図の上ならその場所 */
export function screenToMap(cx: number, cy: number, view: SceneView): { x: number; y: number } {
  const { k, ox, oy, mini } = view;
  if (mini && cx >= mini.x && cx <= mini.x + mini.w && cy >= mini.y && cy <= mini.y + mini.h) {
    return { x: ((cx - mini.x) / mini.w) * MAP_WIDTH, y: ((cy - mini.y) / mini.h) * MAP_HEIGHT };
  }
  return { x: (cx - ox) / k, y: (cy - oy) / k };
}

/** 歩いて行く先: いすの絵（足もとより少し上）の近くならそのいす */
export function walkTarget(p: { x: number; y: number }): { x: number; y: number } {
  let best: { x: number; y: number } | null = null;
  let bd = 20;
  for (const s of SEATS) {
    const d = Math.hypot(s.x - p.x, s.y - 8 - p.y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best ? { x: best.x, y: best.y } : p;
}

/** その場所へ歩き始める（道を探して、最初の曲がり角へ向かう） */
export function walkTo(self: SelfPos, target: { x: number; y: number }) {
  const path = findPath(self.x, self.y, target.x, target.y);
  self.path = path;
  const first = path[0];
  if (first) {
    self.tx = first.x;
    self.ty = first.y;
  }
}

/** 相手の声の大きさ（近ければ 1、離れるほど小さく、最小 0.3） */
export function talkVolume(distance: number) {
  return distance < 90 ? 1 : Math.max(0.3, 1 - ((distance - 90) / (TALK_RADIUS * 1.25 - 90)) * 0.7);
}
