/** チャットの数式（LaTeX）の切り出し。画面で KaTeX に渡す */

export type MathPart = { kind: "text"; text: string } | { kind: "math"; tex: string; display: boolean };

/**
 * 文章を「ふつうの文字」と「数式」に分ける。
 * $$…$$ は独立した行の数式、$…$ は文中の数式。\$ と書くとドルの記号そのもの。
 * 閉じていない $ はそのまま文字として出す。
 */
export function splitMath(src: string): MathPart[] {
  const parts: MathPart[] = [];
  let text = "";
  const pushText = () => {
    if (text) parts.push({ kind: "text", text });
    text = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\" && src[i + 1] === "$") {
      text += "$";
      i += 2;
      continue;
    }
    if (ch === "$") {
      const display = src[i + 1] === "$";
      const open = display ? 2 : 1;
      const close = findClose(src, i + open, display);
      if (close > i + open) {
        pushText();
        parts.push({ kind: "math", tex: src.slice(i + open, close), display });
        i = close + open;
        continue;
      }
    }
    text += ch;
    i++;
  }
  pushText();
  return parts;
}

function findClose(src: string, from: number, display: boolean): number {
  for (let j = from; j < src.length; j++) {
    if (src[j] === "\\") {
      j++;
      continue;
    }
    if (src[j] === "$") {
      if (!display) return j;
      if (src[j + 1] === "$") return j;
    }
    // 文中の数式は改行をまたがない
    if (!display && src[j] === "\n") return -1;
  }
  return -1;
}

/** 数式を含むか（入力中のプレビューを出すか） */
export const hasMath = (text: string) => splitMath(text).some((p) => p.kind === "math");
