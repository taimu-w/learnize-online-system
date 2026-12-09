import { describe, expect, it } from "vitest";
import { formatBirthDate, parseBirthDate } from "../src/shared/birthdate.js";
import { kanaMatches, normalizeKana } from "../src/shared/kana.js";
import { roleFromLoginCode } from "../src/shared/roles.js";

describe("ログインコードの桁数で役割を判別する", () => {
  it.each([
    ["201", "STUDENT"],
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

describe("生年月日の読み取り", () => {
  it.each([
    ["20080415", "2008-04-15"],
    ["2008-04-15", "2008-04-15"],
    ["2008/4/5", "2008-04-05"],
    ["2008.4.15", "2008-04-15"],
    ["2008年4月15日", "2008-04-15"],
    ["２００８０４１５", "2008-04-15"],
    [" 2008 04 15 ", "2008-04-15"],
    ["20000229", "2000-02-29"],
  ])("%s → %s", (input, ymd) => {
    expect(parseBirthDate(input)).toBe(ymd);
  });
  it.each(["", "2008415", "20080230", "20081301", "18000101", "abc", "2008-04"])("読めない: %s", (input) => {
    expect(parseBirthDate(input)).toBeNull();
  });
  it("表示は「2008年4月15日」", () => {
    expect(formatBirthDate("2008-04-05")).toBe("2008年4月5日");
    expect(formatBirthDate(null)).toBe("");
  });
});

describe("ひらがなの照合（初回登録）", () => {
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
