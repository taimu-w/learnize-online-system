/**
 * 自習室の地図を canvas に描く（毎フレーム呼ぶ）。React に依存しない。
 * 見る場所（カメラ）は呼ぶ側が決める（自分を追いかける・スクロールやクリックで動かす）。
 * 描く順番: 背景 → ルームの扉・会議室の扉 → 部屋の名前 → 話せる範囲・会話のグループ → 家具と人（奥から） → 名前・ひとこと → 小さな地図
 */
import type { MeetingSummary, StudySpaceView } from "../../shared/room-types";
import type { PeerInfo } from "../../shared/realtime-types";
import { DOOR_SLOTS, DOOR_WALL_ROW, MAP_HEIGHT, MAP_WIDTH, MEETING_DOOR_SLOTS, MEETING_WALL_ROW, meetingDoorRect, meetingRoomLabel, seatAt, TALK_RADIUS, TILE, ZONES, type Dir } from "../../shared/study-map";
import { randomLook } from "../../shared/avatar-look";
import { ROLE_LABEL } from "../../shared/roles";
import { MIC_OFF_PATHS, QUIET_PATHS } from "../icons";
import { ANCHOR_X, ANCHOR_Y, avatarSprite, SPRITE_H, SPRITE_W, walkPose } from "../room/pixel-avatar";
import { ART, backgrounds, doorSprite, furnitureProps, meetingDoorSprite } from "../room/pixel-world";

/** 地図の上の人（ほかの人の位置は、届いた位置へなめらかに近づける） */
export interface Avatar {
  peer: PeerInfo;
  /** 画面に出している位置（なめらかに動かす） */
  dx: number;
  dy: number;
  /** 歩いている（足を動かす） */
  walking: boolean;
  /** 向き */
  dir: Dir;
  /** 歩いた距離（歩きのコマを決める） */
  dist: number;
}

/** 自分の位置と、向かっている先（tx, ty）、クリックした場所までの道（path） */
export interface SelfPos {
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** サーバーから最初の位置を受け取ったか */
  placed: boolean;
  path: { x: number; y: number }[];
}

export type Door = StudySpaceView["doors"][number];
export interface DoorRect {
  d: Door;
  r: { x: number; y: number; w: number; h: number };
}

/** 描いた結果の見え方（クリックした場所を地図の座標に直すのに使う） */
export interface SceneView {
  /** 拡大の倍率 */
  k: number;
  /** 地図の左上が画面のどこにあるか */
  ox: number;
  oy: number;
  /** 実際に見ている場所のまんなか（地図の座標。地図の外を見せないように直した後） */
  cx: number;
  cy: number;
  /** 小さな地図の場所（出していなければ null） */
  mini: null | { x: number; y: number; w: number; h: number };
}

/** 描くのに使う、そのときの状態 */
export interface SceneState {
  /** 拡大の倍率 */
  zoom: number;
  /** 見る場所のまんなか（地図の座標） */
  cam: { x: number; y: number };
  self: SelfPos;
  selfId: string;
  avatars: Map<string, Avatar>;
  doorRects: DoorRect[];
  groups: string[][];
  /** 話している人（自分は "self"） */
  speaking: Set<string>;
  /** リアクションの絵文字（人ごと、いつまで出すか） */
  bubbles: Map<string, { emoji: string; until: number }>;
  showMap: boolean;
  /** 会議室（地図の扉ごと。使われていない会議室は無い） */
  meetings: MeetingSummary[];
}

/** リアクションの絵文字を出しておく時間 */
export const REACTION_MS = 3000;
/** 絵文字を色つきで描くための字体 */
const EMOJI_FONT = `"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

/** 見た目が届いていない人（念のため） */
export const FALLBACK_LOOK = randomLook("guest");

/** 画面の幅に合わせた、はじめの拡大の倍率 */
export const autoZoom = (w: number) => (w >= 900 ? 1.5 : w >= 600 ? 1.25 : 1);

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** 描くときに共通で使う値 */
interface Frame {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  k: number;
  ox: number;
  oy: number;
  /** 1ドットの大きさ（画面） */
  dot: number;
  now: number;
  sx: (x: number) => number;
  sy: (y: number) => number;
}

/**
 * canvas の大きさを w × h（CSS の px）に合わせて、地図を描く。
 * s.cam を画面のまんなかにする（地図の外は見せない）
 */
export function drawStudyScene(c: HTMLCanvasElement, w: number, h: number, s: SceneState): SceneView | null {
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const k = s.zoom;
  const { x: camX, y: camY } = clampCam(s.cam.x, s.cam.y, w, h, k);
  const ox = Math.round(w / 2 - camX * k);
  const oy = Math.round(h / 2 - camY * k);
  const f: Frame = { ctx, w, h, k, ox, oy, dot: ART * k, now: Date.now(), sx: (x) => ox + x * k, sy: (y) => oy + y * k };

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#2a2236";
  ctx.fillRect(0, 0, w, h);
  // 背景は2枚を交互に（水や植物がゆれる）
  ctx.drawImage(backgrounds()[Math.floor(f.now / 700) % 2]!, ox, oy, MAP_WIDTH * k, MAP_HEIGHT * k);

  drawDoors(f, s.doorRects);
  drawMeetingDoors(f, s.meetings);
  drawZoneNames(f, s.doorRects.length === 0);
  drawTalkRange(f, s);
  const labels = drawPropsAndPeople(f, s);
  drawLabels(f, labels, s.bubbles);
  const mini = s.showMap ? drawMiniMap(f, s) : null;
  return { k, ox, oy, cx: camX, cy: camY, mini };
}

/** 見る場所のまんなかを、地図の外を見せないように直す（地図が画面より小さければ地図のまんなか） */
export function clampCam(x: number, y: number, w: number, h: number, k: number): { x: number; y: number } {
  return {
    x: MAP_WIDTH * k <= w ? MAP_WIDTH / 2 : Math.min(MAP_WIDTH - w / 2 / k, Math.max(w / 2 / k, x)),
    y: MAP_HEIGHT * k <= h ? MAP_HEIGHT / 2 : Math.min(MAP_HEIGHT - h / 2 / k, Math.max(h / 2 / k, y)),
  };
}

/** 会議室の扉と、上の札（名前・使っている人数）。使っている会議室は扉の前を橙に光らせる */
function drawMeetingDoors({ ctx, k, dot, now, sx, sy }: Frame, meetings: MeetingSummary[]) {
  MEETING_DOOR_SLOTS.forEach((tx, i) => {
    const slot = i + 1;
    const m = meetings.find((x) => x.slot === slot);
    const r = meetingDoorRect(slot);
    ctx.fillStyle = m ? `rgba(242,163,60,${0.28 + 0.12 * Math.sin(now / 350)})` : "rgba(92,194,138,0.22)";
    roundRect(ctx, sx(r.x), sy(r.y), r.w * k, r.h * k, 6 * k);
    ctx.fill();
    ctx.drawImage(meetingDoorSprite(!!m), sx(tx * TILE), sy((MEETING_WALL_ROW - 1) * TILE), 32 * dot, 32 * dot);
    // 札（小さく表示しているときは、となりと重ならないように短くする）
    const small = k < 0.9;
    const label = small ? meetingRoomLabel(slot).replace("会議室", "") : meetingRoomLabel(slot);
    const sub = m ? `${m.people.length}/${m.maxPeople}${small ? "" : "人"}${m.full && !small ? " 満員" : ""}` : small ? "" : "空き";
    const x = sx(tx * TILE + TILE);
    const y = sy((MEETING_WALL_ROW - 1) * TILE) - 2;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const fs = Math.max(8, Math.round(6 + 4 * k));
    ctx.font = `bold ${fs}px sans-serif`;
    const tw = Math.max(ctx.measureText(label).width, ctx.measureText(sub).width) + fs;
    const th = sub ? fs * 2.6 : fs * 1.6;
    ctx.fillStyle = m ? "rgba(122,62,10,0.9)" : "rgba(30,70,60,0.85)";
    roundRect(ctx, x - tw / 2, y - th, tw, th, 5);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, x, sub ? y - th * 0.68 : y - th / 2);
    ctx.font = `${Math.max(7, fs - 2)}px sans-serif`;
    ctx.fillStyle = m ? "#ffd9a8" : "#b8f0d2";
    if (sub) ctx.fillText(sub, x, y - th * 0.27);
  });
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}

/** ルームの扉（開いている扉は緑に光らせる） */
function drawDoors({ ctx, k, dot, now, sx, sy }: Frame, doorRects: DoorRect[]) {
  doorRects.forEach(({ d, r }, i) => {
    const tx = DOOR_SLOTS[i % DOOR_SLOTS.length]!;
    const open = d.state === "open";
    if (open) {
      ctx.fillStyle = `rgba(92,194,138,${0.3 + 0.15 * Math.sin(now / 300)})`;
      roundRect(ctx, sx(r.x), sy(r.y), r.w * k, r.h * k, 6 * k);
      ctx.fill();
    }
    ctx.drawImage(doorSprite(open), sx(tx * TILE), sy((DOOR_WALL_ROW - 1) * TILE), 32 * dot, 32 * dot);
  });
}

/** 部屋の名前の札。扉が1つも無ければ、扉が出る場所に説明を出す */
function drawZoneNames({ ctx, k, sx, sy }: Frame, noDoors: boolean) {
  ctx.font = `bold ${Math.round(11 + k)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const z of ZONES) {
    const x = sx(z.label.tx * TILE + TILE / 2);
    const y = sy(z.label.ty * TILE + TILE / 2);
    const tw = ctx.measureText(z.name).width + 16;
    ctx.fillStyle = "rgba(255,250,240,0.9)";
    roundRect(ctx, x - tw / 2, y - 11, tw, 22, 6);
    ctx.fill();
    ctx.strokeStyle = "#a08ab8";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#4a3d5e";
    ctx.fillText(z.name, x, y + 1);
  }
  if (noDoors) {
    const x = sx(36 * TILE);
    const y = sy(19 * TILE);
    ctx.font = `${Math.round(10 + k)}px sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    const t = "今日のあなたのルームが、ここに扉で出ます";
    const tw = ctx.measureText(t).width + 14;
    roundRect(ctx, x - tw / 2, y - 10, tw, 20, 6);
    ctx.fill();
    ctx.fillStyle = "#5b6475";
    ctx.fillText(t, x, y + 1);
  }
}

/** 自分の話せる範囲（点線の楕円）と、会話のグループ（人どうしを結ぶ線） */
function drawTalkRange({ ctx, k, sx, sy }: Frame, s: SceneState) {
  if (s.self.placed) {
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(sx(s.self.x), sy(s.self.y), TALK_RADIUS * k, TALK_RADIUS * k * 0.8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = "rgba(92,194,138,0.75)";
  ctx.lineWidth = 3;
  ctx.setLineDash([2, 6]);
  for (const g of s.groups) {
    const pts = g.map((id) => s.avatars.get(id)).filter((a): a is Avatar => !!a);
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++) {
        ctx.beginPath();
        ctx.moveTo(sx(pts[i]!.dx), sy(pts[i]!.dy));
        ctx.lineTo(sx(pts[j]!.dx), sy(pts[j]!.dy));
        ctx.stroke();
      }
  }
  ctx.setLineDash([]);
}

/** 名前の札を出す場所（人を描いた後に、いちばん上に描く） */
interface Label {
  x: number;
  top: number;
  a: Avatar;
  isSelf: boolean;
  talking: boolean;
}

/** 家具と人を、奥（y が小さい方）から順に重ねて描く。いすの上で止まっている人は座らせる */
function drawPropsAndPeople({ ctx, w, h, ox, oy, dot, sx, sy }: Frame, s: SceneState): Label[] {
  const items: { y: number; draw: () => void }[] = [];
  for (const p of furnitureProps()) {
    const x = ox + p.x * dot;
    const y = oy + p.y * dot;
    const pw = p.canvas.width * dot;
    const ph = p.canvas.height * dot;
    if (x > w || y > h || x + pw < 0 || y + ph < 0) continue; // 画面の外
    items.push({ y: p.sortY, draw: () => ctx.drawImage(p.canvas, x, y, pw, ph) });
  }
  const labels: Label[] = [];
  for (const a of s.avatars.values()) {
    const p = a.peer;
    const isSelf = p.id === s.selfId;
    let x = a.dx;
    let y = a.dy;
    let dir = a.dir;
    let pose = a.walking ? walkPose(a.dist) : ("stand" as const);
    let sit = false;
    const seat = a.walking ? null : seatAt(x, y);
    if (seat) {
      x = seat.x;
      y = seat.y + 6;
      dir = seat.dir;
      pose = "sit";
      sit = true;
    }
    const talking = s.speaking.has(isSelf ? "self" : p.id);
    const X = sx(x);
    const Y = sy(y);
    if (X < -80 || X > w + 80 || Y < -120 || Y > h + 80) continue;
    labels.push({ x: X, top: Y - (sit ? 30 : 32) * dot, a, isSelf, talking });
    items.push({
      y: seat ? seat.y : y,
      draw: () => {
        if (!sit) {
          // 足もとの影
          ctx.fillStyle = "rgba(45,36,56,0.28)";
          ctx.beginPath();
          ctx.ellipse(X, Y, 8 * dot, 2.6 * dot, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        if (talking) {
          ctx.strokeStyle = "rgba(92,220,140,0.9)";
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.ellipse(X, Y, 11 * dot, 4 * dot, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.drawImage(avatarSprite(p.avatar ?? FALLBACK_LOOK, dir, pose), Math.round(X - ANCHOR_X * dot), Math.round(Y - ANCHOR_Y * dot), SPRITE_W * dot, SPRITE_H * dot);
      },
    });
  }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) it.draw();
  return labels;
}

/** 名前の札に添えるアイコンの大きさ（px） */
const ICON_PX = 11;

/** 線のアイコン（24×24 の SVG の形）を名前の札の中に白で描く */
function drawLineIcon(ctx: CanvasRenderingContext2D, paths: string[], x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(ICON_PX / 24, ICON_PX / 24);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const d of paths) ctx.stroke(new Path2D(d));
  ctx.restore();
}

/** 名前の札（話している人は音の印）と、その上にひとことの吹き出し・リアクションの絵文字 */
function drawLabels({ ctx, now }: Frame, labels: Label[], bubbles: SceneState["bubbles"]) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const l of labels) {
    const p = l.a.peer;
    const name = `${p.name}${p.role !== "STUDENT" ? `（${ROLE_LABEL[p.role]}）` : ""}`;
    const icons = [...(p.quiet ? [QUIET_PATHS] : []), ...(!p.media.mic ? [MIC_OFF_PATHS] : [])];
    ctx.font = "bold 12px sans-serif";
    const nw = ctx.measureText(name).width;
    const iw = icons.length * (ICON_PX + 2) + (icons.length ? 2 : 0);
    const tw = nw + iw + (l.talking ? 14 : 0) + 12;
    const ny = l.top - 4;
    ctx.fillStyle = l.isSelf ? "rgba(14,140,210,0.92)" : "rgba(30,24,44,0.78)";
    roundRect(ctx, l.x - tw / 2, ny - 9, tw, 18, 9);
    ctx.fill();
    let cx = l.x - tw / 2 + 6;
    if (l.talking) {
      ctx.fillStyle = "#6ee7a0";
      for (let b = 0; b < 3; b++) {
        const bh = 3 + Math.abs(Math.sin(now / 120 + b * 1.3)) * 6;
        ctx.fillRect(cx + b * 3.5, ny - bh / 2, 2, bh);
      }
      cx += 14;
    }
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 12px sans-serif";
    ctx.fillText(name, cx, ny + 0.5);
    icons.forEach((paths, i) => drawLineIcon(ctx, paths, cx + nw + 4 + i * (ICON_PX + 2), ny - ICON_PX / 2));
    ctx.textAlign = "center";
    // ひとこと（白い吹き出し）
    let top = ny - 9;
    if (p.status) {
      ctx.font = "12px sans-serif";
      const bw = Math.min(200, ctx.measureText(p.status).width) + 16;
      const bh = 24;
      const by = ny - 14 - bh;
      ctx.fillStyle = "#ffffff";
      roundRect(ctx, l.x - bw / 2, by, bw, bh, 10);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(l.x - 5, by + bh - 1);
      ctx.lineTo(l.x + 5, by + bh - 1);
      ctx.lineTo(l.x, by + bh + 5);
      ctx.fill();
      ctx.strokeStyle = "#cfc6dc";
      ctx.lineWidth = 1;
      roundRect(ctx, l.x - bw / 2, by, bw, bh, 10);
      ctx.stroke();
      ctx.fillStyle = "#2d2438";
      ctx.fillText(p.status, l.x, by + bh / 2 + 1, 190);
      top = by;
    }
    // リアクションの絵文字（ぽんと大きくなって出て、少しずつ上へ浮かび、最後に薄くなる）
    const bubble = bubbles.get(p.id);
    if (bubble && bubble.until > now) {
      const age = REACTION_MS - (bubble.until - now);
      const pop = Math.min(1, age / 180);
      const grow = pop < 1 ? 0.6 + pop * 0.6 : 1.2 - Math.min(0.2, (age - 180) / 600);
      const rise = (age / REACTION_MS) * 18;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (bubble.until - now) / 500));
      ctx.font = `${Math.round(30 * grow)}px ${EMOJI_FONT}`;
      ctx.fillText(bubble.emoji, l.x, top - 20 - rise);
      ctx.restore();
    }
  }
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}

/** 右下の小さな地図（見えている範囲の枠、扉、人。自分は黄、同じ会話の人は緑） */
function drawMiniMap({ ctx, w, h, k, ox, oy }: Frame, s: SceneState): SceneView["mini"] {
  const mw = Math.round(Math.min(220, w * 0.34));
  const mh = Math.round((mw * MAP_HEIGHT) / MAP_WIDTH);
  const mx = w - mw - 10;
  const my = h - mh - 10;
  const scale = mw / MAP_WIDTH;
  ctx.fillStyle = "rgba(20,16,30,0.7)";
  roundRect(ctx, mx - 4, my - 4, mw + 8, mh + 8, 8);
  ctx.fill();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(backgrounds()[0]!, mx, my, mw, mh);
  ctx.imageSmoothingEnabled = false;
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(mx + Math.max(0, -ox / k) * scale, my + Math.max(0, -oy / k) * scale, Math.min(MAP_WIDTH, w / k) * scale, Math.min(MAP_HEIGHT, h / k) * scale);
  s.doorRects.forEach(({ d, r }) => {
    ctx.fillStyle = d.state === "open" ? "#5cc28a" : "#9aa3ae";
    ctx.fillRect(mx + (r.x + r.w / 2) * scale - 3, my + r.y * scale - 5, 6, 5);
  });
  MEETING_DOOR_SLOTS.forEach((_, i) => {
    const r = meetingDoorRect(i + 1);
    ctx.fillStyle = s.meetings.some((m) => m.slot === i + 1) ? "#f2a33c" : "#7fd1e8";
    ctx.fillRect(mx + (r.x + r.w / 2) * scale - 3, my + r.y * scale - 5, 6, 5);
  });
  const mine = s.groups.find((g) => g.includes(s.selfId)) ?? [];
  for (const a of s.avatars.values()) {
    const isSelf = a.peer.id === s.selfId;
    ctx.fillStyle = isSelf ? "#ffd84d" : mine.includes(a.peer.id) ? "#5cdc8c" : "#ffffff";
    ctx.strokeStyle = "#2d2438";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(mx + a.dx * scale, my + a.dy * scale, isSelf ? 4 : 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  return { x: mx, y: my, w: mw, h: mh };
}
