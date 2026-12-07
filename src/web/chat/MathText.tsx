import katex from "katex";
import "katex/dist/katex.min.css";
import { splitMath } from "../../shared/math";

function MathPiece({ tex, display }: { tex: string; display: boolean }) {
  // trust: false（既定）で、\href などの危ない命令は使えない。間違った式は赤字でそのまま出る
  const html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: "ignore", maxSize: 20, maxExpand: 200 });
  return display ? (
    <span className="my-1 block overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span dangerouslySetInnerHTML={{ __html: html }} />
  );
}

/** 数式（LaTeX）入りの文章を表示する */
export function MathText({ text }: { text: string }) {
  return (
    <span className="whitespace-pre-wrap break-words">
      {splitMath(text).map((p, i) => (p.kind === "text" ? <span key={i}>{p.text}</span> : <MathPiece key={i} tex={p.tex} display={p.display} />))}
    </span>
  );
}

