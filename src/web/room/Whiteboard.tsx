/**
 * ホワイトボード（アプリ内の簡単なもの。外部サービスは使わない）。
 * ペン・蛍光ペン・消しゴム・図形（線・矢印・四角・円）・文字（$…$ で数式 LaTeX）・画像・選択と移動・元に戻す・ページ。
 * 文字と画像は OneNote のように好きな場所に置ける（文字はその場で打つ。画像は貼り付け・ドロップ・ファイルを選ぶ）。
 * 内容は保存しない（ルームが閉じると消える、仕様）。座標は論理座標（WB_WIDTH × WB_HEIGHT）
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type DragEvent as RDragEvent, type PointerEvent as RPointerEvent, type SVGProps } from "react";
import { MathText } from "../MathText";
import { drawItem, moveItem, newId } from "./whiteboard-draw";
import { imageFiles, imageToDataUrl } from "./whiteboard-image";
import { hitItem, WB_COLORS, WB_TEXT_SIZES, WB_HEIGHT, WB_MAX_POINTS, WB_MAX_TEXT, WB_WIDTH, type WbBoard, type WbImage, type WbItem, type WbOp, type WbText } from "../../shared/whiteboard";
import { ArrowIcon, EllipseIcon, EraserIcon, ExpandIcon, HighlighterIcon, ImageIcon, LineIcon, MoveIcon, PenIcon, RectIcon, TextIcon, TrashIcon, UndoIcon } from "../icons";

export type WbTool = "pen" | "marker" | "eraser" | "line" | "arrow" | "rect" | "ellipse" | "text" | "move";

const TOOLS: { tool: WbTool; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { tool: "pen", label: "ペン", icon: PenIcon },
  { tool: "marker", label: "蛍光ペン", icon: HighlighterIcon },
  { tool: "eraser", label: "消しゴム", icon: EraserIcon },
  { tool: "line", label: "直線", icon: LineIcon },
  { tool: "arrow", label: "矢印", icon: ArrowIcon },
  { tool: "rect", label: "四角", icon: RectIcon },
  { tool: "ellipse", label: "円", icon: EllipseIcon },
  { tool: "text", label: "文字・数式", icon: TextIcon },
  { tool: "move", label: "選択・移動（ダブルクリックで文字）", icon: MoveIcon },
];

const WIDTHS = [2, 4, 8, 16];
/** 画像の大きさを変えるつまみの半径（画面の px） */
const HANDLE_PX = 12;
/** 画像の最小の幅（論理座標） */
const MIN_IMAGE = 40;

/** 文字の入力欄。sid は入力欄ごとの番号（古い入力欄から外れたときに、新しい入力欄を閉じないため） */
type Editor = { sid: number; x: number; y: number; text: string; style: TextStyle; editing?: WbText };
/** 文字の色・大きさ・太さ */
type TextStyle = { color: string; size: number; bold: boolean };

/** 白い紙に白い文字は見えないので、文字の色が白なら黒にする */
const textColorOf = (c: string) => (c === "#ffffff" ? WB_COLORS[0] : c);
/** 大きさを1段上げ下げする（段階に無い大きさなら近い段から） */
function stepSize(size: number, dir: 1 | -1): number {
  const sizes: number[] = [...WB_TEXT_SIZES];
  if (dir > 0) return sizes.find((v) => v > size) ?? sizes[sizes.length - 1];
  return [...sizes].reverse().find((v) => v < size) ?? sizes[0];
}
let editorSeq = 0;

/** 文字の幅を測る（入力欄をその場の大きさにするため） */
let measureCtx: CanvasRenderingContext2D | null = null;
function textWidthPx(text: string, fontPx: number, bold = false): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * fontPx;
  measureCtx.font = `${bold ? "bold " : ""}${fontPx}px system-ui, sans-serif`;
  return Math.max(...text.split("\n").map((l) => measureCtx!.measureText(l).width));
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
  large = false,
  onToggleLarge,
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
  /** 「全員をこのページへ」を出す（講師・管理者） */
  canLead: boolean;
  onLead: (page: number) => void;
  /** 大きく表示しているか（そのときは「大きく表示」のボタンを出さない） */
  large?: boolean;
  /** 大きく表示にする（無ければボタンを出さない） */
  onToggleLarge?: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 800, h: 500 });
  const [tool, setTool] = useState<WbTool>("pen");
  const [color, setColor] = useState<string>(WB_COLORS[0]);
  const [width, setWidth] = useState(4);
  const [textSize, setTextSize] = useState(40);
  const [textBold, setTextBold] = useState(false);
  const [grid, setGrid] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [draft, setDraft] = useState<WbItem | null>(null);
  const [editor, setEditorState] = useState<Editor | null>(null);
  // 文字を置く処理が2回動かないように（ボードを押したときと入力欄から外れたときの両方で置くため）、今の入力欄を ref にも持つ
  const editorRef = useRef<Editor | null>(null);
  const setEditor = (e: Editor | null) => {
    editorRef.current = e;
    setEditorState(e);
  };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [undoStack, setUndoStack] = useState<Undo[]>([]);
  const textRefs = useRef(new Map<string, HTMLDivElement>());
  const fileRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ start: { x: number; y: number }; item?: WbItem; erased?: Set<string>; resize?: boolean } | null>(null);
  const lastDraftSent = useRef(0);
  /** 最後にポインターがあった場所（貼り付けた画像・文字をそこに置く） */
  const lastPoint = useRef<{ x: number; y: number } | null>(null);

  const scale = size.w / WB_WIDTH;
  const items = useMemo(() => board.items.filter((i) => i.page === page), [board.items, page]);
  const selected = items.find((i) => i.id === selectedId) ?? null;

  // ページや道具を変えたら、選択を外す
  useEffect(() => setSelectedId(null), [page, tool]);
  // お知らせは数秒で消す
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(t);
  }, [message]);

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
    // 背景は透明（下に画像を重ねるため。白は枠の背景で出す）
    ctx.clearRect(0, 0, WB_WIDTH, WB_HEIGHT);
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

  const toBoard = (e: { clientX: number; clientY: number }) => {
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
    if (item?.kind === "image") return; // 画像は大きいので途中の形は送らない
    const now = Date.now();
    if (!force && now - lastDraftSent.current < 60) return;
    lastDraftSent.current = now;
    onDraft(item);
  };

  /** 文字の入力を始める（そこにある文字なら書き直す） */
  const openEditorAt = (x: number, y: number) => {
    const hit = hitTop(x, y, 4);
    const sid = ++editorSeq;
    if (hit?.kind === "text") setEditor({ sid, x: hit.x, y: hit.y, text: hit.text, style: { color: hit.color, size: hit.size, bold: hit.bold ?? false }, editing: hit });
    else setEditor({ sid, x, y, text: "", style: { color: textColorOf(color), size: textSize, bold: textBold } });
  };

  /** 画像のつまみ（右下）を押したか */
  const onHandle = (x: number, y: number) => {
    if (selected?.kind !== "image") return false;
    const r = HANDLE_PX / scale;
    return Math.hypot(x - (selected.x + selected.w), y - (selected.y + selected.h)) <= r * 1.5;
  };

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const p = toBoard(e);
    // 入力中の文字は、ほかの場所を押したら置く（OneNote と同じ）
    if (editorRef.current) {
      commitText();
      if (tool !== "text") return;
    }
    if (tool === "text") {
      // 押したことで入力欄から外れて（blur）すぐ閉じないように、ふつうのマウスの動きを止める
      e.preventDefault();
      openEditorAt(p.x, p.y);
      return;
    }
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (tool === "eraser") {
      drag.current = { start: p, erased: new Set() };
      eraseAt(p.x, p.y);
      return;
    }
    if (tool === "move") {
      if (selected && onHandle(p.x, p.y)) {
        drag.current = { start: p, item: selected, resize: true };
        return;
      }
      const hit = hitTop(p.x, p.y, 8);
      setSelectedId(hit?.id ?? null);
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
    const p = toBoard(e);
    lastPoint.current = p;
    const d = drag.current;
    if (!d) return;
    if (tool === "eraser") return eraseAt(p.x, p.y);
    if (tool === "move" && d.item) {
      if (d.resize && d.item.kind === "image") {
        // 縦横比はそのまま
        const w = Math.max(MIN_IMAGE, Math.min(WB_WIDTH * 2, d.item.w + (p.x - d.start.x)));
        const h = Math.max(10, (w * d.item.h) / d.item.w);
        setDraft({ ...d.item, w: Math.round(w), h: Math.round(h) });
        return;
      }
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
        if (draft.kind === "image" && d.item.kind === "image") {
          // 画像は位置と大きさだけを送る（データを送り直さない）
          const f = (i: WbImage): WbOp => ({ op: "frame", id: i.id, x: i.x, y: i.y, w: i.w, h: i.h });
          push(f(draft), f(d.item), d.resize ? "大きさ" : "移動");
        } else {
          push({ op: "update", item: draft }, { op: "update", item: d.item }, "移動");
        }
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
    const editor = editorRef.current;
    if (!editor) return;
    editorRef.current = null;
    const text = editor.text.trim();
    const { color: tc, size: ts, bold } = editor.style;
    if (editor.editing) {
      const e = editor.editing;
      if (!text) push({ op: "remove", ids: [e.id] }, { op: "add", item: e }, "文字を消す");
      else if (text !== e.text || tc !== e.color || ts !== e.size || bold !== (e.bold ?? false)) {
        const item: WbItem = { ...e, text, color: tc, size: ts, bold };
        push({ op: "update", item }, { op: "update", item: e }, "文字を直す");
      }
    } else if (text) {
      const item: WbItem = { id: newId(selfId), page, kind: "text", x: editor.x, y: editor.y, text, color: tc, size: ts, bold };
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
      if ((last.undo.op === "frame" || last.undo.op === "update") && !board.items.some((i) => i.id === (last.undo.op === "frame" ? last.undo.id : (last.undo as { item: WbItem }).item.id))) return s.slice(0, -1);
      onOp(last.undo);
      return s.slice(0, -1);
    });
  }, [board.items, board.pages, onOp]);

  const removeSelected = useCallback(() => {
    if (!selected) return;
    onOp({ op: "remove", ids: [selected.id] });
    setUndoStack((s) => [...s.slice(-99), { undo: { op: "add", item: selected }, label: "消す" }]);
    setSelectedId(null);
  }, [selected, onOp]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (editor || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        e.preventDefault();
        undo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        e.preventDefault();
        removeSelected();
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [undo, editor, selected, removeSelected]);

  /** 画像を置く。場所は (x, y) を中心に、ボードの半分に収まる大きさ */
  const placeImages = async (files: Blob[], at?: { x: number; y: number }) => {
    let offset = 0;
    for (const file of files) {
      try {
        const img = await imageToDataUrl(file);
        const k = Math.min(1, (WB_WIDTH * 0.5) / img.w, (WB_HEIGHT * 0.5) / img.h);
        const w = Math.max(MIN_IMAGE, Math.round(img.w * k));
        const h = Math.max(10, Math.round(img.h * k));
        const c = at ?? lastPoint.current ?? { x: WB_WIDTH / 2, y: WB_HEIGHT / 2 };
        const x = Math.round(Math.max(0, Math.min(WB_WIDTH - w, c.x - w / 2)) + offset);
        const y = Math.round(Math.max(0, Math.min(WB_HEIGHT - h, c.y - h / 2)) + offset);
        offset += 30;
        const item: WbItem = { id: newId(selfId), page, kind: "image", x, y, w, h, src: img.src };
        push({ op: "add", item }, { op: "remove", ids: [item.id] }, "画像");
        setTool("move");
        setSelectedId(item.id);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "画像を貼れませんでした");
      }
    }
  };

  // 貼り付け（Ctrl+V）: 画像はボードに置く。文字は、入力中でなければその場所に文字として置く
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = imageFiles(e.clipboardData);
      const inField = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
      // ほかの入力欄（チャットなど）への貼り付けは邪魔しない。ボードの入力欄は画像だけ受ける
      if (inField && !(e.target as HTMLElement).dataset.wbEditor) return;
      if (files.length > 0) {
        e.preventDefault();
        void placeImages(files);
        return;
      }
      if (inField) return;
      const text = e.clipboardData?.getData("text/plain")?.trim();
      if (!text) return;
      e.preventDefault();
      const at = lastPoint.current ?? { x: 80, y: 80 };
      const item: WbItem = { id: newId(selfId), page, kind: "text", x: at.x, y: at.y, text: text.slice(0, WB_MAX_TEXT), color: textColorOf(color), size: textSize, bold: textBold };
      push({ op: "add", item }, { op: "remove", ids: [item.id] }, "文字");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const onDrop = (e: RDragEvent<HTMLDivElement>) => {
    setDropping(false);
    const files = imageFiles(e.dataTransfer);
    if (files.length === 0) return;
    e.preventDefault();
    void placeImages(files, toBoard(e));
  };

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
  // 文字の道具では、色・大きさ・太さを入力中の文字にもすぐ当てる（打っている途中・書き直している文字も変わる）
  const textStyle: TextStyle = editor?.style ?? { color: textColorOf(color), size: textSize, bold: textBold };
  const setTextStyle = (patch: Partial<TextStyle>) => {
    if (patch.size !== undefined) setTextSize(patch.size);
    if (patch.bold !== undefined) setTextBold(patch.bold);
    const cur = editorRef.current;
    if (cur) setEditor({ ...cur, style: { ...cur.style, ...patch } });
  };
  const textMode = tool === "text" || !!editor;
  // ボタンを押しても文字の入力欄からフォーカスを外さない（外れると、入力中の文字がそこで置かれてしまうため）
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();
  const palette = (
    <>
        <span className="mx-1 h-6 w-px bg-slate-200" />
        {/* 文字には白を出さない（白い紙では見えないため） */}
        {WB_COLORS.filter((c) => !textMode || c !== "#ffffff").map((c) => {
          const on = textMode ? textStyle.color === c : color === c;
          return (
            <button
              key={c}
              type="button"
              aria-label={`色 ${c}`}
              aria-pressed={on}
              onMouseDown={keepFocus}
              onClick={() => {
                setColor(c);
                if (textMode) setTextStyle({ color: textColorOf(c) });
              }}
              className={`h-6 w-6 rounded-full ring-offset-1 ${on ? "ring-2 ring-sky-500" : "ring-1 ring-slate-300"}`}
              style={{ background: c }}
            />
          );
        })}
        <span className="mx-1 h-6 w-px bg-slate-200" />
        {textMode ? (
          <>
            <button
              type="button"
              title="文字を小さく"
              aria-label="文字を小さく"
              onMouseDown={keepFocus}
              onClick={() => setTextStyle({ size: stepSize(textStyle.size, -1) })}
              aria-disabled={textStyle.size <= WB_TEXT_SIZES[0]}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 aria-disabled:opacity-40"
            >
              A−
            </button>
            <span className="w-7 text-center text-xs tabular-nums text-slate-600" title="文字の大きさ">
              {textStyle.size}
            </span>
            <button
              type="button"
              title="文字を大きく"
              aria-label="文字を大きく"
              onMouseDown={keepFocus}
              onClick={() => setTextStyle({ size: stepSize(textStyle.size, 1) })}
              aria-disabled={textStyle.size >= WB_TEXT_SIZES[WB_TEXT_SIZES.length - 1]}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-base font-semibold text-slate-700 hover:bg-slate-100 aria-disabled:opacity-40"
            >
              A＋
            </button>
            <button
              type="button"
              title="太字"
              aria-label="太字"
              aria-pressed={textStyle.bold}
              onMouseDown={keepFocus}
              onClick={() => setTextStyle({ bold: !textStyle.bold })}
              className={`flex h-8 w-8 items-center justify-center rounded-lg text-base font-black ${textStyle.bold ? "bg-slate-700 text-white" : "text-slate-700 hover:bg-slate-100"}`}
            >
              B
            </button>
          </>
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
    <div className="flex h-full w-full select-none flex-col gap-2">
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
              commitText();
              setTool(t.tool);
            }}
            className={`flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-lg ${tool === t.tool ? "bg-sky-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}
          >
            <t.icon />
          </button>
        ))}
        <button
          type="button"
          title="画像を置く（Ctrl+V で貼り付け・ドロップもできます）"
          aria-label="画像を置く"
          onClick={() => fileRef.current?.click()}
          className="flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-lg text-slate-700 hover:bg-slate-100"
        >
          <ImageIcon />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void placeImages(files, { x: WB_WIDTH / 2, y: WB_HEIGHT / 2 });
          }}
        />
        {compact ? (
          <span className="relative">
            <button
              type="button"
              aria-label="色と太さ"
              onMouseDown={keepFocus}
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
        <button type="button" onClick={undo} disabled={undoStack.length === 0} className="flex h-8 items-center gap-1 rounded-lg px-2 text-slate-700 hover:bg-slate-100 disabled:opacity-40" title="元に戻す（Ctrl+Z）">
          <UndoIcon /> 戻す
        </button>
        <button type="button" onClick={clearPage} className="flex h-8 items-center gap-1 rounded-lg px-2 text-slate-700 hover:bg-slate-100" title="このページを全部消す">
          <TrashIcon /> 全消し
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
          {/* 大きく表示のときは、上の帯に「元の表示」がある */}
          {onToggleLarge && !large && (
            <button
              type="button"
              onClick={onToggleLarge}
              className="flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
              title="ホワイトボードを画面いっぱいに大きく表示する（ビデオやボタンを隠す）"
            >
              <ExpandIcon className="text-sm" /> 大きく表示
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
          onDoubleClick={(e) => {
            // 選択・移動のときは、ダブルクリックした場所に文字を書く（文字の上なら書き直す）
            if (tool !== "move" || editorRef.current) return;
            const p = toBoard(e);
            if (hitTop(p.x, p.y, 4)?.kind === "image") return;
            setSelectedId(null);
            openEditorAt(p.x, p.y);
          }}
          onDragOver={(e) => {
            if (![...e.dataTransfer.types].includes("Files")) return;
            e.preventDefault();
            setDropping(true);
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={onDrop}
        >
          {/* 画像（線や図形の下。画像の上に書き込める） */}
          {items.map((it) => {
            if (it.kind !== "image") return null;
            const v = draft?.id === it.id && draft.kind === "image" ? draft : it;
            return (
              <img
                key={it.id}
                src={it.src}
                alt=""
                draggable={false}
                className="pointer-events-none absolute select-none"
                style={{ left: v.x * scale, top: v.y * scale, width: v.w * scale, height: v.h * scale }}
              />
            );
          })}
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
                style={{ left: it.x * scale, top: it.y * scale, fontSize: it.size * scale, color: it.color, fontWeight: it.bold ? 700 : undefined }}
              >
                <MathText text={it.text} />
              </div>
            ) : null,
          )}
          {draft?.kind === "text" && (
            <div className="pointer-events-none absolute opacity-70" style={{ left: draft.x * scale, top: draft.y * scale, fontSize: draft.size * scale, color: draft.color, fontWeight: draft.bold ? 700 : undefined }}>
              <MathText text={draft.text} />
            </div>
          )}
          {/* 選んだ物の枠。画像は右下のつまみで大きさを変える */}
          {tool === "move" && selected?.kind === "image" && (() => {
            const v = draft?.id === selected.id && draft.kind === "image" ? draft : selected;
            return (
              <>
                <div className="pointer-events-none absolute ring-2 ring-sky-500" style={{ left: v.x * scale, top: v.y * scale, width: v.w * scale, height: v.h * scale }} />
                <div
                  className="pointer-events-none absolute rounded-full border-2 border-white bg-sky-500 shadow"
                  style={{ left: (v.x + v.w) * scale - HANDLE_PX / 2, top: (v.y + v.h) * scale - HANDLE_PX / 2, width: HANDLE_PX, height: HANDLE_PX }}
                />
                {!draft && (
                  <button
                    type="button"
                    className="absolute flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-xs text-red-700 shadow ring-1 ring-slate-300 hover:bg-red-50"
                    style={{ left: v.x * scale, top: Math.max(0, v.y * scale - 26) }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={removeSelected}
                  >
                    <TrashIcon /> 画像を消す
                  </button>
                )}
              </>
            );
          })()}
          {/* 文字の入力（押した場所でそのまま打つ） */}
          {editor && (
            <div
              key={editor.sid}
              className="absolute z-10"
              style={{ left: editor.x * scale, top: editor.y * scale, maxWidth: Math.max(120, size.w - editor.x * scale - 4) }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <textarea
                ref={(el) => {
                  // 出た直後に入力できるようにする（autoFocus は押した後のフォーカスの移動で外れることがあるため）
                  if (el && document.activeElement !== el) requestAnimationFrame(() => el.focus());
                }}
                data-wb-editor="1"
                rows={Math.max(1, editor.text.split("\n").length)}
                value={editor.text}
                onChange={(e) => setEditor({ ...editor, text: e.target.value })}
                onBlur={() => {
                  if (editorRef.current?.sid === editor.sid) commitText();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) commitText();
                  if (e.key === "Escape") setEditor(null);
                }}
                placeholder="ここに入力（数式は $x^2$）"
                className="block select-text resize-none overflow-hidden rounded border border-dashed border-sky-400 bg-white/70 p-0 leading-snug outline-none placeholder:text-slate-400"
                style={{
                  fontSize: editor.style.size * scale,
                  color: editor.style.color,
                  fontWeight: editor.style.bold ? 700 : undefined,
                  width: Math.min(Math.max(120, size.w - editor.x * scale - 4), Math.max(160, textWidthPx(editor.text, editor.style.size * scale, editor.style.bold) + 24)),
                }}
              />
              {editor.text.includes("$") && (
                <div className="mt-1 max-h-32 overflow-auto rounded bg-slate-50/95 px-2 py-1 text-sm shadow ring-1 ring-slate-200">
                  <MathText text={editor.text} />
                </div>
              )}
              <div className="mt-0.5 text-[10px] text-slate-500">ほかの場所を押すと置く・Esc でやめる</div>
            </div>
          )}
          {dropping && <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-sky-500/10 text-sm font-semibold text-sky-700 ring-4 ring-inset ring-sky-400">ここに画像を置く</div>}
          {message && <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-lg bg-slate-800/90 px-3 py-1.5 text-xs text-white">{message}</div>}
        </div>
      </div>
    </div>
  );
}
