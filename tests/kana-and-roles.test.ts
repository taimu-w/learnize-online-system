import { describe, expect, it } from "vitest";
import { kanaMatches, normalizeKana } from "../src/shared/kana.js";
import { roleFromLoginCode } from "../src/shared/roles.js";

describe("ログインコードの桁数で役割を判別する", () => {
  it.each([
    ["101", "STUDENT"],
    ["12", "TEACHER"],
    ["0001", "ADMIN"],
    ["1", null],
    ["12345", null],
    ["1a", null],
    ["", null],
  ])("%s → %s", (code, role) => {
    expect(roleFromLoginCode(code)).toBe(role);
  });
});

describe("ひらがなの照合", () => {
  it("空白・全角半角・カタカナの揺れを許す", () => {
    expect(normalizeKana(" や まだ　")).toBe("やまだ");
    expect(kanaMatches("ヤマダ", "やまだ")).toBe(true);
    expect(kanaMatches("ﾔﾏﾀﾞ", "やまだ")).toBe(true);
  });
  it("違う名前・空欄は一致しない", () => {
    expect(kanaMatches("やまた", "やまだ")).toBe(false);
    expect(kanaMatches("", "")).toBe(false);
  });
});
