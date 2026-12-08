/**
 * 自習室のアバター（ドット絵のキャラクター）の見た目。画面とサーバーで共通。
 * 見た目は選ぶ項目の組み合わせで決まり、絵は画面で描く（src/web/room/pixel-avatar.ts）
 */

export const SKIN_TONES = ["#ffe3cc", "#fbd3b0", "#eab48c", "#c98e66", "#94603f"] as const;

export const HAIR_STYLES = [
  { id: "short", label: "ショート" },
  { id: "bob", label: "ボブ" },
  { id: "long", label: "ロング" },
  { id: "ponytail", label: "ポニーテール" },
  { id: "twintails", label: "ツインテール" },
  { id: "bun", label: "おだんご" },
  { id: "spiky", label: "ツンツン" },
  { id: "curly", label: "くるくる" },
  { id: "buzz", label: "ぼうず" },
] as const;
export type HairStyle = (typeof HAIR_STYLES)[number]["id"];

export const HAIR_COLORS = ["#3a2a24", "#6b4430", "#a8683c", "#e7b85a", "#2d3142", "#c0504d", "#e89ab5", "#7d8be0", "#e9e4df"] as const;

export const OUTFITS = [
  { id: "hoodie", label: "パーカー" },
  { id: "tshirt", label: "Tシャツ" },
  { id: "uniform", label: "ブレザー" },
  { id: "sweater", label: "セーター" },
  { id: "overall", label: "オーバーオール" },
] as const;
export type Outfit = (typeof OUTFITS)[number]["id"];

/** 服の色 */
export const OUTFIT_COLORS = ["#4fa3e0", "#5cc28a", "#f28b50", "#ef7fa8", "#9b7be0", "#f2c94c", "#3fb8af", "#e05a5a", "#3d4a7a", "#f4f1ea"] as const;

export const BOTTOMS = [
  { id: "jeans", label: "ジーンズ", color: "#4a6fa5", skirt: false },
  { id: "black", label: "黒のズボン", color: "#3b3b4f", skirt: false },
  { id: "khaki", label: "チノパン", color: "#c4a574", skirt: false },
  { id: "navySkirt", label: "紺のスカート", color: "#3d4a7a", skirt: true },
  { id: "pinkSkirt", label: "ピンクのスカート", color: "#ee93b0", skirt: true },
  { id: "plaidSkirt", label: "チェックのスカート", color: "#c2414b", skirt: true },
] as const;
export type Bottom = (typeof BOTTOMS)[number]["id"];

export const ACCESSORIES = [
  { id: "none", label: "なし" },
  { id: "glasses", label: "めがね" },
  { id: "roundGlasses", label: "まるめがね" },
  { id: "headphones", label: "ヘッドホン" },
  { id: "cap", label: "ぼうし" },
  { id: "ribbon", label: "リボン" },
  { id: "catEars", label: "ねこみみ" },
  { id: "flower", label: "お花" },
] as const;
export type Accessory = (typeof ACCESSORIES)[number]["id"];

/** アバターの見た目（WebSocket で全員に送る） */
export interface AvatarLook {
  /** 服の色 "#rrggbb" */
  color: string;
  /** 肌の色（SKIN_TONES の番号） */
  skin: number;
  hair: HairStyle;
  hairColor: string;
  outfit: Outfit;
  bottom: Bottom;
  accessory: Accessory;
}

const ids = <T extends { id: string }>(list: readonly T[]) => list.map((x) => x.id) as [T["id"], ...T["id"][]];
export const HAIR_STYLE_IDS = ids(HAIR_STYLES);
export const OUTFIT_IDS = ids(OUTFITS);
export const BOTTOM_IDS = ids(BOTTOMS);
export const ACCESSORY_IDS = ids(ACCESSORIES);

/** 文字列から決まった数（同じ人はいつも同じ見た目になるように） */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 乱数（seed を渡すと同じ結果） */
export function randomLook(seed?: string): AvatarLook {
  let n = seed === undefined ? Math.floor(Math.random() * 2 ** 32) : hash(seed);
  const pick = <T>(list: readonly T[]): T => {
    n = Math.imul(n ^ (n >>> 15), 2246822519) >>> 0;
    n = (n ^ (n >>> 13)) >>> 0;
    return list[n % list.length]!;
  };
  return {
    color: pick(OUTFIT_COLORS),
    skin: pick([0, 1, 1, 2, 2, 3, 4]),
    hair: pick(HAIR_STYLE_IDS),
    hairColor: pick(HAIR_COLORS.slice(0, 5)),
    outfit: pick(OUTFIT_IDS),
    bottom: pick(BOTTOM_IDS),
    accessory: pick(["none", "none", "none", ...ACCESSORY_IDS] as const),
  };
}

/** 保存されていない値・古い値を直す */
export function normalizeLook(raw: Partial<Record<keyof AvatarLook, unknown>>, fallbackSeed: string): AvatarLook {
  const d = randomLook(fallbackSeed);
  const inList = <T extends string>(v: unknown, list: readonly T[], def: T): T => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : def);
  const color = (v: unknown, def: string) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : def);
  return {
    color: color(raw.color, d.color),
    skin: typeof raw.skin === "number" && Number.isInteger(raw.skin) && raw.skin >= 0 && raw.skin < SKIN_TONES.length ? raw.skin : d.skin,
    hair: inList(raw.hair, HAIR_STYLE_IDS, d.hair),
    hairColor: color(raw.hairColor, d.hairColor),
    outfit: inList(raw.outfit, OUTFIT_IDS, d.outfit),
    bottom: inList(raw.bottom, BOTTOM_IDS, d.bottom),
    accessory: inList(raw.accessory, ACCESSORY_IDS, d.accessory),
  };
}
