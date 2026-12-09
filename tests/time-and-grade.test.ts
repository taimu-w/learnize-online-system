import { describe, expect, it } from "vitest";
import {
  DATE_KEY_RE,
  dateKeyToDate,
  dayOffsetLabel,
  defaultTargetWeek,
  jstDateTime,
  jstHHMM,
  jstMonthKey,
  jstMonthStart,
  MONTH_KEY_RE,
  monthDateRange,
  shiftMonth,
  mondayOf,
  slotsOfWeek,
  slotTimesOfDay,
  slotTimesOfWeekday,
  toJst,
  weekPoint,
} from "../src/shared/time.js";
import { promoteGrade } from "../src/shared/grade.js";

const DEFAULT = { lessonWeekdays: [1, 2, 3, 4, 5, 6], dayStartTime: "17:00", dayEndTime: "21:30", slotMinutes: 30 };

describe("日本時間の計算", () => {
  it("日本時間の日時を作り、戻せる", () => {
    const d = jstDateTime("2026-12-07", "17:00");
    expect(d.toISOString()).toBe("2026-12-07T08:00:00.000Z");
    expect(toJst(d)).toMatchObject({ dateKey: "2026-12-07", weekday: 1, hour: 17, minute: 0 });
  });

  it("日付が変わる前後（UTCでは前日）でも日本時間の日付になる", () => {
    expect(toJst(new Date("2026-12-06T15:30:00Z")).dateKey).toBe("2026-12-07");
  });

  it("その週の月曜", () => {
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
    expect(mondayOf("2026-12-12")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07"); // 日曜
  });

  it("対象の週: 月曜はその週、火〜日は次の週", () => {
    expect(defaultTargetWeek(jstDateTime("2026-12-07", "08:00"))).toBe("2026-12-07");
    expect(defaultTargetWeek(jstDateTime("2026-12-08", "08:00"))).toBe("2026-12-14");
    expect(defaultTargetWeek(jstDateTime("2026-12-12", "15:00"))).toBe("2026-12-14");
    expect(defaultTargetWeek(jstDateTime("2026-12-13", "23:00"))).toBe("2026-12-14");
  });

  it("締め切りなど: 対象週の月曜からのずれ", () => {
    expect(weekPoint("2026-12-14", -2, "15:00")).toEqual(jstDateTime("2026-12-12", "15:00")); // 前の週の土曜
    expect(weekPoint("2026-12-14", -1, "22:00")).toEqual(jstDateTime("2026-12-13", "22:00")); // 日曜
    expect(dayOffsetLabel(-2)).toBe("前の週の土曜");
    expect(dayOffsetLabel(-1)).toBe("前の週の日曜");
    expect(dayOffsetLabel(0)).toBe("その週の月曜");
  });

  it("初期値は1日9枠（17:00〜21:00開始）、週54枠（月〜土）", () => {
    const times = slotTimesOfDay(DEFAULT);
    expect(times).toHaveLength(9);
    expect(times[0]).toBe("17:00");
    expect(times.at(-1)).toBe("21:00");
    const slots = slotsOfWeek("2026-12-14", DEFAULT);
    expect(slots).toHaveLength(54);
    expect(slots.some((s) => s.dateKey === "2026-12-20")).toBe(false); // 日曜は無し
  });

  it("曜日と時間帯を変えると枠も変わる", () => {
    expect(slotsOfWeek("2026-12-14", { ...DEFAULT, lessonWeekdays: [6], dayEndTime: "18:00" })).toHaveLength(2);
  });

  it("曜日ごとの時間帯: 土曜だけ午前も、月曜だけ早めから", () => {
    const s = {
      ...DEFAULT,
      weekdayTimeRanges: {
        // わざと遅い順に入れても、早い順に並ぶ
        "6": [
          { start: "17:00", end: "21:30" },
          { start: "10:00", end: "12:00" },
        ],
        "1": [{ start: "16:00", end: "21:30" }],
      },
    };
    expect(slotTimesOfWeekday(s, 6)).toEqual(["10:00", "10:30", "11:00", "11:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00"]);
    expect(slotTimesOfWeekday(s, 1)[0]).toBe("16:00");
    expect(slotTimesOfWeekday(s, 1)).toHaveLength(11);
    expect(slotTimesOfWeekday(s, 3)).toEqual(slotTimesOfDay(DEFAULT)); // 指定の無い曜日はいつもの時間帯
    const slots = slotsOfWeek("2026-12-14", s);
    expect(slots).toHaveLength(9 * 4 + 11 + 13);
    // 日付の順、同じ日の中は時刻の順
    const sat = slots.filter((x) => x.dateKey === "2026-12-19");
    expect(sat[0]).toMatchObject({ time: "10:00", startAt: jstDateTime("2026-12-19", "10:00") });
    expect(sat.map((x) => x.time)).toEqual([...sat.map((x) => x.time)].sort());
    // 空の配列は「いつもと同じ」
    expect(slotTimesOfWeekday({ ...DEFAULT, weekdayTimeRanges: { "2": [] } }, 2)).toEqual(slotTimesOfDay(DEFAULT));
  });
});

describe("学年の自動更新", () => {
  it.each([
    ["中学3年", "高校1年"],
    ["高校1年", "高校2年"],
    ["高校3年", "既卒生"],
    ["既卒生", "既卒生"],
  ])("%s → %s", (from, to) => {
    expect(promoteGrade(from).next).toBe(to);
  });

  it("形が違う値は変えずに、管理者に知らせる印を付ける", () => {
    expect(promoteGrade("高1")).toEqual({ next: "高1", changed: false, unknown: true });
    expect(promoteGrade("")).toEqual({ next: "", changed: false, unknown: false });
  });
});

describe("時刻・月の計算（共通の関数）", () => {
  it("日本時間の時刻を HH:mm で出す（Date と ISO 文字列）", () => {
    expect(jstHHMM(new Date("2026-12-07T08:05:00Z"))).toBe("17:05");
    expect(jstHHMM("2026-12-07T15:30:00Z")).toBe("00:30");
  });

  it("月キー: 日本時間で数え、ずらすと年をまたぐ", () => {
    // UTC では11月30日だが、日本時間では12月1日
    expect(jstMonthKey(new Date("2026-11-30T15:00:00Z"))).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(jstMonthStart("2027-01").toISOString()).toBe("2026-12-31T15:00:00.000Z");
    expect(monthDateRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });

  it("日付キーと月キーの形", () => {
    expect(DATE_KEY_RE.test("2026-12-07")).toBe(true);
    expect(DATE_KEY_RE.test("2026-12-7")).toBe(false);
    expect(MONTH_KEY_RE.test("2026-12")).toBe(true);
    expect(MONTH_KEY_RE.test("2026-13")).toBe(false);
    expect(dateKeyToDate("2026-12-07").toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });
});
