import { describe, expect, it } from "vitest";
import { hasMath, splitMath } from "../src/shared/math.js";

describe("チャットの数式の切り出し", () => {
  it("$…$ は文中、$$…$$ は1行の数式", () => {
    expect(splitMath("答えは $x^2$ です")).toEqual([
      { kind: "text", text: "答えは " },
      { kind: "math", tex: "x^2", display: false },
      { kind: "text", text: " です" },
    ]);
    expect(splitMath("$$\\int_0^1 f(x)\\,dx$$")).toEqual([{ kind: "math", tex: "\\int_0^1 f(x)\\,dx", display: true }]);
  });

  it("\\$ はドルの記号、閉じていない $ は文字のまま", () => {
    expect(splitMath("100\\$ です")).toEqual([{ kind: "text", text: "100$ です" }]);
    expect(splitMath("$5 の本")).toEqual([{ kind: "text", text: "$5 の本" }]);
    expect(hasMath("$5 と $6")).toBe(true);
    expect(hasMath("ふつうの文")).toBe(false);
  });

  it("文中の数式は改行をまたがない", () => {
    expect(splitMath("$a\nb$")).toEqual([{ kind: "text", text: "$a\nb$" }]);
  });
});
