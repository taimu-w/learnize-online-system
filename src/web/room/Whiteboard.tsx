/**
 * ホワイトボード（アプリ内の簡単なもの。外部サービスは使わない）。
 * ペン・蛍光ペン・消しゴム・図形（線・矢印・四角・円）・文字（$…$ で数式 LaTeX）・移動・元に戻す・ページ。
 * 内容は保存しない（ルームが閉じると消える、仕様）。座標は論理座標（WB_WIDTH × WB_HEIGHT）
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { MathText } from "../MathText";
import { hitItem, WB_COLORS, WB_HEIGHT, WB_MAX_POINTS, WB_WIDTH, type WbBoard, type WbItem, type WbOp, type WbText } from "../../shared/whiteboard";

export type WbTool = "pen" | "marker" | "eraser" | "line" | "arrow" | "rect" | "ellipse" | "text" | "move";

const TOOLS: { tool: WbTool; label: string; icon: string }[] = [
  { tool: "pen", label: "ペン", icon: "✏️" },
  { tool: "marker", label: "蛍光ペン", icon: "🖍️" },
  { tool: "eraser", label: "消しゴム", icon: "🧽" },
  { tool: "line", label: "直線", icon: "／" },
  { tool: "arrow", label: "矢印", icon: "↗" },
  { tool: "rect", label: "四角", icon: "▭" },
  { tool: "ellipse", label: "円", icon: "◯" },
  { tool: "text", label: "文字・数式", icon: "T" },
  { tool: "move", label: "移動", icon: "✋" },
];

const WIDTHS = [2, 4, 8, 16];

let seq = 0;
const newId = (prefix: string) => `${prefix.slice(0, 8)}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

function drawItem(ctx: CanvasRenderingContext2D, item: WbItem) {
  if (item.kind === "text") return; // 文字は HTML で重ねる（数式を KaTeX で出すため）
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

function moveItem(item: WbItem, dx: number, dy: number): WbItem {
  switch (item.kind) {
    case "stroke":
      return { ...item, points: item.points.map((v, i) => Math.round((v + (i % 2 === 0 ? dx : dy)) * 10) / 10) };
    case "shape":
      return { ...item, x1: item.x1 + dx, y1: item.y1 + dy, x2: item.x2 + dx, y2: item.y2 + dy };
    case "text":
      return { ...item, x: item.x + dx, y: item.y + dy };
  }
}

type Undo = { undo: WbOp; label: string };

export function Whiteboard({
  board,
  page,
  onPage,
  onOp,
  onDraft,
  drafts,
  selfId,
  canLead,
  onLead,
}: {
  board: WbBoard;
  page: number;
  onPage: (p: number) => void;
  /** 自分の操作（親がボードに当てて、サーバーに送る） */
  onOp: (op: WbOp) => void;
  /** 描いている途中の線（ほかの人に見せる） */
  onDraft: (item: WbItem | null) => void;
  /** ほかの人の描いている途中の線 */
  drafts: Map<string, WbItem>;
  selfId: string;
  /** 「全員をこのページへ」を出す（講師・塾長） */
  canLead: boolean;
  onLead: (page: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 800, h: 500 });
  const [tool, setTool] = useState<WbTool>("pen");
  const [color, setColor] = useState<string>(WB_COLORS[0]);
  const [width, setWidth] = useState(4);
  const [textSize, setTextSize] = useState(40);
  const [grid, setGrid] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [draft, setDraft] = useState<WbItem | null>(null);
  const [editor, setEditor] = useState<{ x: number; y: number; text: string; editing?: WbText } | null>(null);
  const [undoStack, setUndoStack] = useState<Undo[]>([]);
  const textRefs = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<{ start: { x: number; y: number }; item?: WbItem; erased?: Set<string> } | null>(null);
  const lastDraftSent = useRef(0);

  const scale = size.w / WB_WIDTH;
  const items = useMemo(() => board.items.filter((i) => i.page === page), [board.items, page]);

  // 枠の大きさ（16:10 で、親に収まるいちばん大きい形）
  useLayoutEffect(() => {
    const el = wrapRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const w = Math.max(200, Math.min(r.width, (r.height - 4) * (WB_WIDTH / WB_HEIGHT)));
      setSize({ w, h: (w * WB_HEIGHT) / WB_WIDTH });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 描く
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(size.w * dpr);
    c.height = Math.round(size.h * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, WB_WIDTH, WB_HEIGHT);
    if (grid) {
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      for (let x = 50; x < WB_WIDTH; x += 50) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, WB_HEIGHT);
        ctx.stroke();
      }
      for (let y = 50; y < WB_HEIGHT; y += 50) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(WB_WIDTH, y);
        ctx.stroke();
      }
    }
    for (const it of items) if (it.id !== draft?.id) drawItem(ctx, it);
    for (const d of drafts.values()) if (d.page === page) drawItem(ctx, d);
    if (draft) drawItem(ctx, draft);
  }, [items, drafts, draft, size, scale, grid, page]);

  const toBoard = (e: RPointerEvent) => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / scale) * 10) / 10, y: Math.round(((e.clientY - r.top) / scale) * 10) / 10 };
  };

  const push = useCallback(
    (op: WbOp, undo: WbOp, label: string) => {
      onOp(op);
      setUndoStack((s) => [...s.slice(-99), { undo, label }]);
    },
    [onOp],
  );

  const textBox = (it: WbItem) => {
    const el = textRefs.current.get(it.id);
    return el ? { w: el.offsetWidth / scale, h: el.offsetHeight / scale } : undefined;
  };

  const hitTop = (x: number, y: number, r: number) => {
    for (let i = items.length - 1; i >= 0; i--) if (hitItem(items[i], x, y, r, textBox(items[i]))) return items[i];
    return null;
  };

  const sendDraft = (item: WbItem | null, force = false) => {
    const now = Date.now();
    if (!force && now - lastDraftSent.current < 60) return;
    lastDraftSent.current = now;
    onDraft(item);
  };

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (editor) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const p = toBoard(e);
    if (tool === "text") {
      const hit = hitTop(p.x, p.y, 4);
      if (hit?.kind === "text") setEditor({ x: hit.x, y: hit.y, text: hit.text, editing: hit });
      else setEditor({ x: p.x, y: p.y, text: "" });
      return;
    }
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (tool === "eraser") {
      drag.current = { start: p, erased: new Set() };
      eraseAt(p.x, p.y);
      return;
    }
    if (tool === "move") {
      const hit = hitTop(p.x, p.y, 8);
      drag.current = hit ? { start: p, item: hit } : null;
      return;
    }
    drag.current = { start: p };
    if (tool === "pen" || tool === "marker") {
      setDraft({ id: newId(selfId), page, kind: "stroke", tool, color, width, points: [p.x, p.y] });
    } else {
      setDraft({ id: newId(selfId), page, kind: "shape", shape: tool as "line" | "arrow" | "rect" | "ellipse", color, width, x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    }
  };

  const eraseAt = (x: number, y: number) => {
    const d = drag.current;
    if (!d?.erased) return;
    const hits = items.filter((i) => !d.erased!.has(i.id) && hitItem(i, x, y, 10 / Math.max(scale, 0.3), textBox(i)));
    if (hits.length === 0) return;
    for (const h of hits) d.erased.add(h.id);
    // 消した物は、元に戻すで同じ物を置き直す
    onOp({ op: "remove", ids: hits.map((h) => h.id) });
    setUndoStack((s) => [...s.slice(-99), ...hits.map((h) => ({ undo: { op: "add", item: h } as WbOp, label: "消しゴム" }))]);
  };

  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const p = toBoard(e);
    if (tool === "eraser") return eraseAt(p.x, p.y);
    if (tool === "move" && d.item) {
      setDraft(moveItem(d.item, p.x - d.start.x, p.y - d.start.y));
      return;
    }
    setDraft((cur) => {
      if (!cur) return cur;
      let next: WbItem = cur;
      if (cur.kind === "stroke") {
        const pts = cur.points;
        const lx = pts[pts.length - 2];
        const ly = pts[pts.length - 1];
        if (Math.hypot(p.x - lx, p.y - ly) < 1.5 / Math.max(scale, 0.3) || pts.length >= WB_MAX_POINTS - 2) return cur;
        next = { ...cur, points: [...pts, p.x, p.y] };
      } else if (cur.kind === "shape") {
        let { x, y } = p;
        // Shift で水平・垂直・正方形・正円
        if (e.shiftKey) {
          const dx = x - cur.x1;
          const dy = y - cur.y1;
          if (cur.shape === "rect" || cur.shape === "ellipse") {
            const m = Math.max(Math.abs(dx), Math.abs(dy));
            x = cur.x1 + Math.sign(dx || 1) * m;
            y = cur.y1 + Math.sign(dy || 1) * m;
          } else if (Math.abs(dx) > Math.abs(dy)) y = cur.y1;
          else x = cur.x1;
        }
        next = { ...cur, x2: x, y2: y };
      }
      sendDraft(next);
      return next;
    });
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (tool === "eraser") return;
    if (tool === "move") {
      if (d.item && draft && draft.id === d.item.id) {
        push({ op: "update", item: draft }, { op: "update", item: d.item }, "移動");
      }
      setDraft(null);
      return;
    }
    if (draft) {
      const tiny = draft.kind === "shape" && Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) < 3;
      if (!tiny) push({ op: "add", item: draft }, { op: "remove", ids: [draft.id] }, "描く");
    }
    setDraft(null);
    sendDraft(null, true);
  };

  const commitText = () => {
    if (!editor) return;
    const text = editor.text.trim();
    if (editor.editing) {
      if (!text) push({ op: "remove", ids: [editor.editing.id] }, { op: "add", item: editor.editing }, "文字を消す");
      else if (text !== editor.editing.text) {
        const item: WbItem = { ...editor.editing, text };
        push({ op: "update", item }, { op: "update", item: editor.editing }, "文字を直す");
      }
    } else if (text) {
      const item: WbItem = { id: newId(selfId), page, kind: "text", x: editor.x, y: editor.y, text, color: color === "#ffffff" ? WB_COLORS[0] : color, size: textSize };
      push({ op: "add", item }, { op: "remove", ids: [item.id] }, "文字");
    }
    setEditor(null);
  };

  const undo = useCallback(() => {
    setUndoStack((s) => {
      const last = s[s.length - 1];
      if (!last) return s;
      // 消された物を置き直すとき、もうある物は置かない（ほかの人が戻した等）
      if (last.undo.op === "add" && board.items.some((i) => i.id === (last.undo as { item: WbItem }).item.id)) return s.slice(0, -1);
      if (last.undo.op === "add" && last.undo.item.page >= board.pages) return s.slice(0, -1);
      onOp(last.undo);
      return s.slice(0, -1);
    });
  }, [board.items, board.pages, onOp]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "z" && !editor && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [undo, editor]);

  const clearPage = () => {
    if (items.length === 0) return;
    if (!confirm(`${page + 1}ページ目をすべて消しますか？（全員のボードから消えます）`)) return;
    const removed = items;
    onOp({ op: "clear", page });
    setUndoStack((s) => [...s.slice(-99), ...removed.map((item) => ({ undo: { op: "add", item } as WbOp, label: "ページを消す" }))]);
  };

  const cursor = tool === "move" ? "grab" : tool === "text" ? "text" : tool === "eraser" ? "cell" : "crosshair";
  // 狭い画面（スマホ）は、色と太さをボタン1つにまとめる
  const compact = size.w < 640;
  const palette = (
    <>
        <span className="mx-1 h-6 w-px bg-slate-200" />
        {WB_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`色 ${c}`}
            aria-pressed={color === c}
            onClick={() => setColor(c)}
            className={`h-6 w-6 rounded-full ring-offset-1 ${color === c ? "ring-2 ring-sky-500" : "ring-1 ring-slate-300"}`}
            style={{ background: c }}
          />
        ))}
        <span className="mx-1 h-6 w-px bg-slate-200" />
        {tool === "text" ? (
          <select value={textSize} onChange={(e) => setTextSize(Number(e.target.value))} className="h-8 rounded-lg border border-slate-300 px-1 text-xs" aria-label="文字の大きさ">
            <option value={28}>小</option>
            <option value={40}>中</option>
            <option value={60}>大</option>
            <option value={90}>特大</option>
          </select>
        ) : (
          WIDTHS.map((w) => (
            <button
              key={w}
              type="button"
              aria-label={`太さ ${w}`}
              aria-pressed={width === w}
              onClick={() => setWidth(w)}
              className={`flex h-8 w-8 items-center justify-center rounded-lg ${width === w ? "bg-slate-200" : "hover:bg-slate-100"}`}
            >
              <span className="rounded-full bg-slate-700" style={{ width: Math.min(18, w + 2), height: Math.min(18, w + 2) }} />
            </button>
          ))
        )}
    </>
  );

  return (
    <div className="flex h-full w-full flex-col gap-2">
      {/* 道具 */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-white p-1.5 text-sm shadow-sm ring-1 ring-slate-200">
        {TOOLS.map((t) => (
          <button
            key={t.tool}
            type="button"
            title={t.label}
            aria-label={t.label}
            aria-pressed={tool === t.tool}
            onClick={() => {
              setTool(t.tool);
              setEditor(null);
            }}
            className={`h-8 min-w-8 rounded-lg px-1.5 font-semibold ${tool === t.tool ? "bg-sky-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}
          >
            {t.icon}
          </button>
        ))}
        {compact ? (
          <span className="relative">
            <button
              type="button"
              aria-label="色と太さ"
              onClick={() => setPaletteOpen(!paletteOpen)}
              className="flex h-8 items-center gap-1 rounded-lg px-1.5 hover:bg-slate-100"
            >
              <span className="h-5 w-5 rounded-full ring-1 ring-slate-300" style={{ background: color }} />▾
            </button>
            {paletteOpen && (
              <span className="absolute left-0 top-full z-20 mt-1 flex w-60 flex-wrap items-center gap-1 rounded-xl bg-white p-2 shadow-lg ring-1 ring-slate-200" onClick={() => setPaletteOpen(false)}>
                {palette}
              </span>
            )}
          </span>
        ) : (
          palette
        )}
        <span className="mx-1 h-6 w-px bg-slate-200" />
        <button type="button" onClick={undo} disabled={undoStack.length === 0} className="h-8 rounded-lg px-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40" title="元に戻す（Ctrl+Z）">
          ↶ 戻す
        </button>
        <button type="button" onClick={clearPage} className="h-8 rounded-lg px-2 text-slate-700 hover:bg-slate-100" title="このページを全部消す">
          🗑 全消し
        </button>
        <label className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-slate-600 hover:bg-slate-100">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />
          方眼
        </label>
        <span className="ml-auto flex items-center gap-1">
          <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)} className="h-8 w-8 rounded-lg hover:bg-slate-100 disabled:opacity-40" aria-label="前のページ">
            ‹
          </button>
          <span className="text-xs tabular-nums text-slate-600">
            {page + 1} / {board.pages}
          </span>
          <button
            type="button"
            onClick={() => {
              if (page + 1 < board.pages) onPage(page + 1);
              else {
                onOp({ op: "addPage" });
                onPage(page + 1);
              }
            }}
            className="h-8 rounded-lg px-2 hover:bg-slate-100"
            aria-label={page + 1 < board.pages ? "次のページ" : "ページを足す"}
          >
            {page + 1 < board.pages ? "›" : "＋"}
          </button>
          {canLead && (
            <button type="button" onClick={() => onLead(page)} className="h-8 rounded-lg px-2 text-xs text-sky-700 hover:bg-sky-50" title="全員のボードをこのページにする">
              全員をこのページへ
            </button>
          )}
        </span>
      </div>

      {/* ボード */}
      <div className="relative flex min-h-0 flex-1 items-start justify-center">
        <div
          ref={wrapRef}
          className="relative overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-300"
          style={{ width: size.w, height: size.h, touchAction: "none", cursor }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
          {items.map((it) =>
            it.kind === "text" && !(draft?.id === it.id) && editor?.editing?.id !== it.id ? (
              <div
                key={it.id}
                ref={(el) => {
                  if (el) textRefs.current.set(it.id, el);
                  else textRefs.current.delete(it.id);
                }}
                className="pointer-events-none absolute max-w-[90%] select-none leading-snug"
                style={{ left: it.x * scale, top: it.y * scale, fontSize: it.size * scale, color: it.color }}
              >
                <MathText text={it.text} />
              </div>
            ) : null,
          )}
          {draft?.kind === "text" && (
            <div className="pointer-events-none absolute opacity-70" style={{ left: draft.x * scale, top: draft.y * scale, fontSize: draft.size * scale, color: draft.color }}>
              <MathText text={draft.text} />
            </div>
          )}
          {editor && (
            <div
              className="absolute z-10 w-72 max-w-[90%] rounded-lg bg-white p-2 shadow-lg ring-1 ring-sky-300"
              style={{ left: Math.min(editor.x * scale, size.w - 200), top: Math.min(editor.y * scale, size.h - 140) }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <textarea
                autoFocus
                rows={3}
                value={editor.text}
                onChange={(e) => setEditor({ ...editor, text: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) commitText();
                  if (e.key === "Escape") setEditor(null);
                }}
                placeholder="文字。数式は $x^2$ のように $ で囲む"
                className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
              />
              {editor.text.includes("$") && (
                <div className="max-h-24 overflow-auto rounded bg-slate-50 px-2 py-1 text-sm">
                  <MathText text={editor.text} />
                </div>
              )}
              <div className="mt-1 flex justify-end gap-1">
                <button type="button" className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100" onClick={() => setEditor(null)}>
                  やめる
                </button>
                <button type="button" className="rounded bg-sky-600 px-3 py-1 text-xs font-semibold text-white" onClick={commitText}>
                  {editor.editing ? "直す" : "置く"}（Ctrl+Enter）
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
