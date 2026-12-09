/**
 * ホワイトボードに貼る画像を、送れる大きさ（WB_MAX_IMAGE_CHARS 以下の data URL）に縮める。React に依存しない
 */
import { WB_MAX_IMAGE_CHARS } from "../../shared/whiteboard";

/** 長い辺の大きさ（px）。大きすぎる写真はここまで縮める */
const MAX_SIDES = [1600, 1200, 900, 640];
const JPEG_QUALITIES = [0.85, 0.7, 0.55];

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("画像を読み込めませんでした"));
    };
    img.src = url;
  });
}

/**
 * 画像のファイルを data URL にする。まず PNG（図や文字がきれい）で、収まらなければ JPEG で画質と大きさを下げる。
 * 戻り値の w, h は縮めた後の画素数（ボードに置くときの縦横比に使う）
 */
export async function imageToDataUrl(file: Blob): Promise<{ src: string; w: number; h: number }> {
  const img = await loadImage(file);
  const nw = img.naturalWidth || 1;
  const nh = img.naturalHeight || 1;
  for (const side of MAX_SIDES) {
    const k = Math.min(1, side / Math.max(nw, nh));
    const w = Math.max(1, Math.round(nw * k));
    const h = Math.max(1, Math.round(nh * k));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) break;
    ctx.drawImage(img, 0, 0, w, h);
    const png = c.toDataURL("image/png");
    if (png.length <= WB_MAX_IMAGE_CHARS) return { src: png, w, h };
    // JPEG は透明にできないので、白で下を塗ってから描き直す
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    for (const q of JPEG_QUALITIES) {
      const jpg = c.toDataURL("image/jpeg", q);
      if (jpg.length <= WB_MAX_IMAGE_CHARS) return { src: jpg, w, h };
    }
  }
  throw new Error("画像が大きすぎて貼れませんでした");
}

/** 貼り付け・ドロップされたものから画像のファイルを取り出す */
export function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  return [...data.files].filter((f) => /^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type));
}
