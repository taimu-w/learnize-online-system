/**
 * 自習室のアバター（ドット絵のキャラクター）を描く。
 * 1枚 24×34 ドット。4方向 × 歩き4コマ ＋ 座り。描いた絵は見た目ごとにためておく。
 * 足もとが (12, 32) ドット目。画面では 1ドット = 2（論理座標）で描く
 */
import { BOTTOMS, SKIN_TONES, type AvatarLook } from "../../shared/avatar-look";
import type { Dir } from "../../shared/study-map";

export const SPRITE_W = 24;
export const SPRITE_H = 34;
export const ANCHOR_X = 12;
export const ANCHOR_Y = 32;
const OUTLINE = "#2d2438";

export type Pose = "stand" | "walk1" | "walk2" | "walk3" | "sit";

/** 色を明るく（amt > 0）・暗く（amt < 0） */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** ドット単位で塗る道具 */
export class Px {
  constructor(public ctx: CanvasRenderingContext2D) {}
  r(x: number, y: number, w: number, h: number, c: string) {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(x, y, w, h);
  }
  p(x: number, y: number, c: string) {
    this.r(x, y, 1, 1, c);
  }
  /** 行ごとの範囲 [y, x0, x1] で塗る */
  spans(list: [number, number, number][], c: string) {
    for (const [y, x0, x1] of list) this.r(x0, y, x1 - x0 + 1, 1, c);
  }
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** 絵のまわりに1ドットの縁を付ける（ドット絵らしく） */
export function outline(c: HTMLCanvasElement, color = OUTLINE) {
  const ctx = c.getContext("2d")!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const w = c.width;
  const h = c.height;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3]! > 100;
  const edge: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) edge.push(x, y);
  const n = parseInt(color.slice(1), 16);
  for (let k = 0; k < edge.length; k += 2) {
    const i = (edge[k + 1]! * w + edge[k]!) * 4;
    d[i] = (n >> 16) & 255;
    d[i + 1] = (n >> 8) & 255;
    d[i + 2] = n & 255;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

interface Colors {
  skin: string;
  skinShade: string;
  hair: string;
  hairShade: string;
  hairLight: string;
  top: string;
  topShade: string;
  topLight: string;
  bottom: string;
  bottomShade: string;
  skirt: boolean;
  shoe: string;
}

function colorsOf(look: AvatarLook): Colors {
  const skin = SKIN_TONES[look.skin] ?? SKIN_TONES[1];
  const b = BOTTOMS.find((x) => x.id === look.bottom) ?? BOTTOMS[0];
  return {
    skin,
    skinShade: shade(skin, -0.13),
    hair: look.hairColor,
    hairShade: shade(look.hairColor, -0.25),
    hairLight: shade(look.hairColor, 0.3),
    top: look.color,
    topShade: shade(look.color, -0.2),
    topLight: shade(look.color, 0.35),
    bottom: b.color,
    bottomShade: shade(b.color, -0.22),
    skirt: b.skirt,
    shoe: "#5a3e36",
  };
}

// 頭の形（行ごとの範囲）。y は上から
const HEAD: [number, number, number][] = [
  [5, 8, 15],
  [6, 7, 16],
  [7, 6, 17],
  [8, 6, 17],
  [9, 6, 17],
  [10, 6, 17],
  [11, 6, 17],
  [12, 6, 17],
  [13, 6, 17],
  [14, 6, 17],
  [15, 7, 16],
  [16, 8, 15],
];

/** 髪の後ろ側（体より奥に描く部分） */
function hairBack(px: Px, look: AvatarLook, c: Colors, dir: Dir) {
  const h = c.hair;
  const hs = c.hairShade;
  if (dir === "down") {
    if (look.hair === "long") {
      px.r(5, 8, 2, 14, h);
      px.r(17, 8, 2, 14, h);
      px.r(5, 20, 2, 2, hs);
      px.r(17, 20, 2, 2, hs);
    }
    if (look.hair === "twintails") {
      px.r(2, 9, 3, 10, h);
      px.r(19, 9, 3, 10, h);
      px.r(2, 17, 3, 2, hs);
      px.r(19, 17, 3, 2, hs);
      px.r(3, 19, 1, 1, h);
      px.r(20, 19, 1, 1, h);
    }
    if (look.hair === "ponytail") px.r(17, 8, 3, 9, hs);
  }
  if (dir === "left" || dir === "right") {
    // 横向きは左向きで描き、右向きは左右を入れ替える
    if (look.hair === "long") px.r(12, 8, 7, 14, h);
    if (look.hair === "ponytail") {
      px.r(17, 7, 3, 4, h);
      px.r(18, 11, 3, 8, h);
      px.r(18, 17, 3, 2, hs);
    }
    if (look.hair === "twintails") {
      px.r(16, 10, 3, 10, h);
      px.r(16, 18, 3, 2, hs);
    }
  }
}

/** 髪（頭の上・前髪） */
function hairFront(px: Px, look: AvatarLook, c: Colors, dir: Dir) {
  const h = c.hair;
  const hs = c.hairShade;
  const hl = c.hairLight;
  const style = look.hair;
  if (style === "buzz") {
    if (dir === "up") px.spans([[5, 8, 15], [6, 7, 16], [7, 6, 17], [8, 6, 17], [9, 6, 17]], h);
    else px.spans([[5, 8, 15], [6, 7, 16], [7, 6, 17]], h);
    px.r(9, 5, 3, 1, hl);
    return;
  }
  // 頭の上（どの髪型も）
  const cap: [number, number, number][] = [
    [3, 9, 14],
    [4, 7, 16],
    [5, 6, 17],
    [6, 5, 18],
    [7, 5, 18],
    [8, 5, 18],
  ];
  if (style === "curly") cap.unshift([2, 8, 15]);
  if (dir === "up") {
    // 後ろ姿: 頭全体が髪
    const len = style === "short" || style === "spiky" || style === "bun" || style === "ponytail" || style === "twintails" ? 14 : style === "bob" || style === "curly" ? 16 : 21;
    px.spans(cap, h);
    for (let y = 9; y <= len; y++) px.r(style === "long" ? 5 : 6, y, style === "long" ? 14 : 12, 1, y >= len - 1 ? hs : h);
    if (style === "bob" || style === "curly") px.r(5, 9, 14, 7, h);
    if (style === "long") px.r(5, 19, 14, 3, hs);
    if (style === "ponytail") {
      px.r(10, 10, 4, 2, "#f07a9a");
      px.r(10, 12, 4, 8, h);
      px.r(10, 18, 4, 2, hs);
    }
    if (style === "twintails") {
      px.r(3, 9, 3, 10, h);
      px.r(18, 9, 3, 10, h);
      px.r(5, 9, 1, 2, "#f07a9a");
      px.r(18, 9, 1, 2, "#f07a9a");
    }
    px.r(9, 4, 4, 1, hl);
  } else if (dir === "down") {
    px.spans(cap, h);
    // 前髪
    if (style === "spiky") {
      px.spans([[9, 6, 17]], h);
      for (const x of [6, 9, 12, 15]) px.r(x, 10, 2, 1, h);
    } else if (style === "curly") {
      px.spans([[9, 5, 18], [10, 5, 7], [10, 16, 18], [11, 5, 6], [11, 17, 18]], h);
      for (const x of [8, 11, 14]) px.r(x, 9, 2, 2, h);
    } else {
      px.r(6, 9, 12, 1, h);
      px.r(6, 10, 3, 1, h);
      px.r(12, 10, 6, 1, h);
      px.r(6, 11, 1, 1, h);
      px.r(17, 11, 1, 2, h);
    }
    // 横の髪
    if (style === "bob") {
      px.r(5, 9, 2, 7, h);
      px.r(17, 9, 2, 7, h);
      px.r(5, 15, 2, 1, hs);
      px.r(17, 15, 2, 1, hs);
    }
    if (style === "long" || style === "twintails" || style === "ponytail" || style === "short" || style === "bun") {
      px.r(5, 9, 1, 4, h);
      px.r(18, 9, 1, 4, h);
    }
    if (style === "long") {
      px.r(5, 9, 2, 8, h);
      px.r(17, 9, 2, 8, h);
    }
    if (style === "twintails") {
      px.r(4, 8, 2, 2, "#f07a9a");
      px.r(18, 8, 2, 2, "#f07a9a");
    }
    px.r(9, 4, 4, 1, hl);
    px.r(7, 5, 2, 1, hl);
  } else {
    // 横向き（左）
    px.spans(cap, h);
    px.r(11, 9, 8, 5, h);
    px.r(6, 9, 3, 1, h);
    px.r(6, 10, 2, 1, h);
    if (style === "bob" || style === "curly") {
      px.r(11, 9, 8, 8, h);
      px.r(11, 16, 8, 1, hs);
    }
    if (style === "spiky") for (const x of [6, 10, 14]) px.r(x, 2, 2, 2, h);
    if (style === "curly") px.r(5, 8, 2, 3, h);
    px.r(7, 4, 4, 1, hl);
  }
  if (style === "spiky" && dir !== "left" && dir !== "right") {
    for (const x of [7, 11, 15]) px.r(x, 1, 2, 2, h);
    px.r(9, 2, 6, 1, h);
  }
  if (style === "bun") {
    const bx = dir === "down" || dir === "up" ? 9 : 12;
    px.r(bx, 0, 6, 4, h);
    px.r(bx + 1, 0, 2, 1, hl);
    px.r(bx, 3, 6, 1, hs);
  }
}

function face(px: Px, c: Colors, dir: Dir) {
  const eye = "#2a2340";
  if (dir === "down") {
    px.r(8, 11, 2, 2, eye);
    px.r(14, 11, 2, 2, eye);
    px.p(8, 11, "#ffffff");
    px.p(14, 11, "#ffffff");
    px.r(7, 14, 2, 1, "#f7a1a8");
    px.r(15, 14, 2, 1, "#f7a1a8");
    px.r(11, 14, 2, 1, "#c8606c");
    // 耳
    px.r(5, 12, 1, 2, c.skin);
    px.r(18, 12, 1, 2, c.skin);
  } else if (dir === "left") {
    px.r(7, 11, 2, 2, eye);
    px.p(7, 11, "#ffffff");
    px.r(7, 14, 2, 1, "#f7a1a8");
    px.p(6, 14, "#c8606c");
    px.r(12, 12, 1, 2, c.skinShade);
  }
}

function head(px: Px, c: Colors, dir: Dir) {
  px.spans(HEAD, c.skin);
  if (dir === "down") {
    px.r(17, 8, 1, 7, c.skinShade);
    px.r(8, 16, 8, 1, c.skinShade);
  }
  if (dir === "left") px.r(15, 10, 2, 5, c.skinShade);
}

/** 体（服・腕・足）。lift: 歩いて上げている足（0: なし, 1: 左, 2: 右） */
function body(px: Px, look: AvatarLook, c: Colors, dir: Dir, pose: Pose) {
  const sit = pose === "sit";
  const step = pose === "walk1" ? 1 : pose === "walk3" ? 2 : 0;
  const longSleeve = look.outfit !== "tshirt";
  const sleeve = (x: number, y: number, h: number) => {
    if (longSleeve) {
      px.r(x, y, 1, h, c.topShade);
      px.r(x, y + h, 1, 2, c.skin);
    } else {
      px.r(x, y, 1, 2, c.topShade);
      px.r(x, y + 2, 1, h, c.skin);
    }
  };
  if (dir === "down" || dir === "up") {
    // 足
    if (!sit) {
      const legY = 24;
      const l = step === 1 ? -1 : 0;
      const r = step === 2 ? -1 : 0;
      const legColor = c.skirt ? c.skin : c.bottom;
      px.r(9, legY, 2, 6 + l, legColor);
      px.r(13, legY, 2, 6 + r, legColor);
      if (c.skirt) {
        px.r(9, 28 + l, 2, 2, "#ffffff");
        px.r(13, 28 + r, 2, 2, "#ffffff");
      } else {
        px.r(10, legY, 1, 6 + l, c.bottomShade);
        px.r(14, legY, 1, 6 + r, c.bottomShade);
      }
      px.r(8, 30 + l, 3, 2, c.shoe);
      px.r(13, 30 + r, 3, 2, c.shoe);
    } else if (dir === "down") {
      // 座って、ひざを前に出す
      px.r(8, 24, 8, 2, c.skirt ? c.bottom : c.bottom);
      px.r(9, 26, 2, 1, c.skirt ? c.skin : c.bottomShade);
      px.r(13, 26, 2, 1, c.skirt ? c.skin : c.bottomShade);
      px.r(8, 27, 3, 1, c.shoe);
      px.r(13, 27, 3, 1, c.shoe);
    }
    // スカート
    if (c.skirt) {
      px.spans([[22, 8, 15], [23, 7, 16], [24, 7, 16]], c.bottom);
      px.r(7, 25, 10, 1, sit ? c.bottom : c.bottomShade);
      if (look.bottom === "plaidSkirt") for (const x of [9, 12, 15]) px.r(x, 22, 1, 3, shade(c.bottom, 0.3));
    }
    // 胴
    const by = step ? 0 : 0;
    px.spans([[17, 9, 14], [18, 8, 15], [19, 8, 15], [20, 8, 15], [21, 8, 15], [22, 8, 15], [23, 8, 15]], c.top);
    px.r(15, 18, 1, 6, c.topShade);
    if (!c.skirt) px.r(8, 23, 8, 1, c.bottom);
    // 腕（歩くと少し振る）
    const la = step === 1 ? 1 : step === 2 ? -1 : 0;
    sleeve(7, 18 + by + Math.max(0, la), 3);
    sleeve(16, 18 + by + Math.max(0, -la), 3);
    if (dir === "down") {
      // 服の柄（前）
      if (look.outfit === "hoodie") {
        px.r(9, 17, 6, 1, c.topShade);
        px.p(10, 18, "#ffffff");
        px.p(13, 18, "#ffffff");
        px.r(9, 21, 6, 2, c.topShade);
      } else if (look.outfit === "uniform") {
        px.r(11, 17, 2, 3, "#ffffff");
        px.r(11, 18, 2, 3, "#d94b5b");
        px.p(10, 21, c.topLight);
        px.p(13, 21, c.topLight);
      } else if (look.outfit === "sweater") {
        px.r(9, 17, 6, 1, "#ffffff");
        px.r(8, 20, 8, 1, c.topLight);
      } else if (look.outfit === "overall") {
        px.r(9, 17, 6, 7, c.bottom);
        px.r(9, 17, 1, 2, c.bottomShade);
        px.r(14, 17, 1, 2, c.bottomShade);
        px.r(10, 19, 4, 2, c.bottomShade);
        px.p(9, 18, "#f2c94c");
        px.p(14, 18, "#f2c94c");
      } else {
        px.r(11, 17, 2, 1, c.skin);
        px.r(10, 19, 4, 2, c.topLight);
      }
    } else {
      // 後ろ
      if (look.outfit === "hoodie") px.r(9, 17, 6, 3, c.topShade);
      if (look.outfit === "overall") {
        px.r(9, 17, 1, 7, c.bottom);
        px.r(14, 17, 1, 7, c.bottom);
        px.r(9, 21, 6, 3, c.bottom);
      }
    }
  } else {
    // 横向き（左）
    if (!sit) {
      const legColor = c.skirt ? c.skin : c.bottom;
      const back = step === 1 ? 2 : step === 2 ? -2 : 0;
      // 奥の足
      px.r(12 + back, 24, 2, 6, shade(legColor, -0.15));
      px.r(11 + back, 30, 3, 2, shade(c.shoe, -0.2));
      // 手前の足
      px.r(10 - back, 24, 2, 6, legColor);
      px.r(9 - back, 30, 3, 2, c.shoe);
      if (c.skirt) {
        px.r(10 - back, 28, 2, 2, "#ffffff");
      }
    } else {
      px.r(6, 24, 7, 2, c.bottom);
      px.r(6, 26, 2, 3, c.skirt ? c.skin : c.bottomShade);
      px.r(4, 29, 4, 1, c.shoe);
    }
    if (c.skirt) px.spans([[22, 8, 14], [23, 7, 15], [24, 7, 15]], c.bottom);
    px.spans([[17, 9, 13], [18, 9, 14], [19, 9, 14], [20, 9, 14], [21, 9, 14], [22, 9, 14], [23, 9, 14]], c.top);
    px.r(14, 18, 1, 6, c.topShade);
    if (!c.skirt) px.r(9, 23, 6, 1, c.bottom);
    if (look.outfit === "hoodie") px.r(12, 17, 3, 3, c.topShade);
    if (look.outfit === "overall") px.r(9, 19, 4, 5, c.bottom);
    if (look.outfit === "uniform") px.r(9, 17, 2, 3, "#ffffff");
    // 腕
    const swing = step === 1 ? -2 : step === 2 ? 2 : 0;
    const ax = 11 + Math.sign(swing);
    if (longSleeve) {
      px.r(ax, 18, 2, 4, c.topShade);
      px.r(ax + (swing < 0 ? -1 : swing > 0 ? 1 : 0), 22, 2, 2, c.skin);
    } else {
      px.r(ax, 18, 2, 2, c.topShade);
      px.r(ax + (swing < 0 ? -1 : swing > 0 ? 1 : 0), 20, 2, 4, c.skin);
    }
  }
}

function accessory(px: Px, look: AvatarLook, dir: Dir) {
  const a = look.accessory;
  const side = dir === "left" || dir === "right";
  if (a === "glasses" || a === "roundGlasses") {
    const fc = a === "glasses" ? "#3a3a4a" : "#b8743a";
    if (dir === "down") {
      for (const x0 of [7, 13]) {
        px.r(x0, 10, 4, 1, fc);
        px.r(x0, 13, 4, 1, fc);
        px.r(x0, 10, 1, 4, fc);
        px.r(x0 + 3, 10, 1, 4, fc);
      }
      px.r(11, 11, 2, 1, fc);
      if (a === "roundGlasses") {
        px.p(7, 10, "rgba(0,0,0,0)");
      }
    } else if (side) {
      px.r(6, 10, 4, 1, fc);
      px.r(6, 13, 4, 1, fc);
      px.r(6, 10, 1, 4, fc);
      px.r(9, 10, 1, 4, fc);
      px.r(10, 11, 4, 1, fc);
    }
  }
  if (a === "headphones") {
    const band = "#4a4a5c";
    const cup = "#ff8fb1";
    if (dir === "down" || dir === "up") {
      px.r(6, 3, 12, 1, band);
      px.r(5, 4, 1, 6, band);
      px.r(18, 4, 1, 6, band);
      px.r(4, 10, 3, 4, cup);
      px.r(17, 10, 3, 4, cup);
    } else {
      px.r(8, 3, 6, 1, band);
      px.r(13, 4, 1, 6, band);
      px.r(12, 10, 4, 4, cup);
    }
  }
  if (a === "cap") {
    const cc = "#e85d5d";
    px.spans([[3, 8, 15], [4, 6, 17], [5, 5, 18], [6, 5, 18], [7, 5, 18], [8, 5, 18]], cc);
    px.r(9, 4, 4, 1, shade(cc, 0.35));
    px.r(11, 3, 2, 1, "#ffffff");
    if (dir === "down") px.r(5, 9, 14, 1, shade(cc, -0.25));
    else if (side) px.r(2, 8, 5, 2, shade(cc, -0.25));
  }
  if (a === "ribbon") {
    const rc = "#ff6f9c";
    const x = side ? 13 : 14;
    px.r(x, 3, 2, 3, rc);
    px.r(x + 4, 3, 2, 3, rc);
    px.r(x + 2, 4, 2, 2, shade(rc, -0.2));
  }
  if (a === "catEars") {
    const hc = look.hairColor;
    const ears = side ? [10] : [6, 15];
    for (const x of ears) {
      px.spans([[1, x + 1, x + 1], [2, x, x + 2], [3, x, x + 2], [4, x - 1, x + 3]], hc);
      if (dir !== "up") px.r(x + 1, 3, 1, 1, "#ffb3c8");
    }
  }
  if (a === "flower") {
    const x = side ? 13 : 16;
    px.r(x, 4, 3, 3, "#ffffff");
    px.p(x + 1, 3, "#ffffff");
    px.p(x + 1, 7, "#ffffff");
    px.p(x + 1, 5, "#f7c948");
  }
}

function drawSprite(look: AvatarLook, dir: Dir, pose: Pose): HTMLCanvasElement {
  const c = makeCanvas(SPRITE_W, SPRITE_H);
  const ctx = c.getContext("2d")!;
  const px = new Px(ctx);
  const col = colorsOf(look);
  const d: Dir = dir === "right" ? "left" : dir;
  // 歩くと上下にはずむ。座ると少し下がる
  const bob = pose === "walk1" || pose === "walk3" ? -1 : 0;
  ctx.save();
  if (pose === "sit") ctx.translate(0, 2);
  hairBack(px, look, col, d);
  body(px, look, col, d, pose);
  ctx.translate(0, bob);
  head(px, col, d);
  face(px, col, d);
  hairFront(px, look, col, d);
  accessory(px, look, d);
  ctx.restore();
  outline(c);
  if (dir === "right") {
    const m = makeCanvas(SPRITE_W, SPRITE_H);
    const mc = m.getContext("2d")!;
    mc.translate(SPRITE_W, 0);
    mc.scale(-1, 1);
    mc.drawImage(c, 0, 0);
    return m;
  }
  return c;
}

const cache = new Map<string, HTMLCanvasElement>();

export function lookKey(look: AvatarLook) {
  return `${look.color}|${look.skin}|${look.hair}|${look.hairColor}|${look.outfit}|${look.bottom}|${look.accessory}`;
}

export function avatarSprite(look: AvatarLook, dir: Dir, pose: Pose): HTMLCanvasElement {
  const key = `${lookKey(look)}|${dir}|${pose}`;
  let s = cache.get(key);
  if (!s) {
    if (cache.size > 2000) cache.clear();
    s = drawSprite(look, dir, pose);
    cache.set(key, s);
  }
  return s;
}

/** 歩いた距離から、歩きのコマ */
export function walkPose(distance: number): Pose {
  return (["walk1", "walk2", "walk3", "stand"] as const)[Math.floor(distance / 14) % 4]!;
}
