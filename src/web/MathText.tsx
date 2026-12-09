/**
 * 数式（$…$ の LaTeX）を含む文章の表示（KaTeX）と、プレビュー付きの入力欄
 */
import { Fragment, useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

type Part = { kind: "text" | "inline" | "display"; value: string };

/**
 * 文章を「ふつうの文字」と「数式」に分ける。
 * 数式は $$…$$（別の行に大きく）と $…$（文の中）。\$ はドル記号そのもの。
 */
export function splitMath(src: string): Part[] {
  const parts: Part[] = [];
  let text = "";
  let i = 0;
  const flush = () => {
    if (text) parts.push({ kind: "text", value: text });
    text = "";
  };
  while (i < src.length) {
    if (src[i] === "\\" && src[i + 1] === "$") {
      text += "$";
      i += 2;
      continue;
    }
    if (src[i] === "$") {
      const display = src[i + 1] === "$";
      const open = display ? 2 : 1;
      const close = src.indexOf(display ? "$$" : "$", i + open);
      if (close > i + open) {
        flush();
        parts.push({ kind: display ? "display" : "inline", value: src.slice(i + open, close) });
        i = close + open;
        continue;
      }
    }
    text += src[i];
    i++;
  }
  flush();
  return parts;
}

/** 文章を表示する（改行を保ち、$…$ と $$…$$ を KaTeX で数式にする） */
export function MathText({ text, className = "" }: { text: string; className?: string }) {
  const parts = useMemo(() => splitMath(text), [text]);
  return (
    <span className={`block whitespace-pre-wrap break-words ${className}`}>
      {parts.map((p, i) =>
        p.kind === "text" ? (
          <Fragment key={i}>{p.value}</Fragment>
        ) : (
          <span
            key={i}
            className={p.kind === "display" ? "my-1 block overflow-x-auto" : ""}
            // KaTeX の出力（trust: false なのでリンクやスクリプトは入らない）
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(p.value, { displayMode: p.kind === "display", throwOnError: false, trust: false }),
            }}
          />
        ),
      )}
    </span>
  );
}

/** 数式を書ける入力欄（下にプレビューを出す） */
export function MathTextarea({
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  disabled?: boolean;
}) {
  const hasMath = value.includes("$");
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <textarea
        value={value}
        rows={rows}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:bg-slate-50"
      />
      {hasMath && (
        <span className="mt-1 block rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <span className="mb-1 block text-xs text-slate-500">数式のプレビュー</span>
          <MathText text={value} />
        </span>
      )}
    </label>
  );
}

export const MATH_HINT = "数式は $x^2$ のように $ で囲むと表示されます（大きく出すときは $$…$$）";
