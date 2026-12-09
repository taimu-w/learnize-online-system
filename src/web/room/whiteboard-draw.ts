/**
 * ホワイトボードの書き込み（線・図形）の描き方と動かし方。React に依存しない
 */
import type { WbItem } from "../../shared/whiteboard";

let seq = 0;
/** 新しい書き込みの ID（だれの書き込みかの先頭 8 文字＋時刻＋連番） */
export const newId = (prefix: string) => `${prefix.slice(0, 8)}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** 線・図形を canvas に描く（文字は HTML で重ねるので描かない） */
export function drawItem(ctx: CanvasRenderingContext2D, item: WbItem) {
  if (item.kind === "text" || item.kind === "image") return; // 文字・画像は HTML で重ねる（数式は KaTeX で出すため）
  ctx.save();
  ctx.strokeStyle = item.color;
  ctx.fillStyle = item.color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (item.kind === "stroke") {
    const p = item.points;
    const marker = item.tool === "marker";
    ctx.globalAlpha = marker ? 0.35 : 1;
    ctx.lineWidth = marker ? item.width * 2.5 : item.width;
    if (p.length === 2) {
      ctx.beginPath();
      ctx.arc(p[0], p[1], ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      // 中点を通る2次曲線でなめらかにする
      for (let i = 2; i + 3 < p.length; i += 2) {
        const mx = (p[i] + p[i + 2]) / 2;
        const my = (p[i + 1] + p[i + 3]) / 2;
        ctx.quadraticCurveTo(p[i], p[i + 1], mx, my);
      }
      ctx.lineTo(p[p.length - 2], p[p.length - 1]);
      ctx.stroke();
    }
  } else {
    ctx.lineWidth = item.width;
    const { x1, y1, x2, y2 } = item;
    ctx.beginPath();
    if (item.shape === "line" || item.shape === "arrow") {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (item.shape === "arrow") {
        const a = Math.atan2(y2 - y1, x2 - x1);
        const h = Math.max(14, item.width * 4);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - h * Math.cos(a - 0.45), y2 - h * Math.sin(a - 0.45));
        ctx.lineTo(x2 - h * Math.cos(a + 0.45), y2 - h * Math.sin(a + 0.45));
        ctx.closePath();
        ctx.fill();
      }
    } else if (item.shape === "rect") {
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else {
      ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** 書き込みを dx, dy だけ動かしたもの */
export function moveItem(item: WbItem, dx: number, dy: number): WbItem {
  switch (item.kind) {
    case "stroke":
      return { ...item, points: item.points.map((v, i) => Math.round((v + (i % 2 === 0 ? dx : dy)) * 10) / 10) };
    case "shape":
      return { ...item, x1: item.x1 + dx, y1: item.y1 + dy, x2: item.x2 + dx, y2: item.y2 + dy };
    case "text":
    case "image":
      return { ...item, x: item.x + dx, y: item.y + dy };
  }
}
