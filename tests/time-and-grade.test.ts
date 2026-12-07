import { describe, expect, it } from "vitest";
import {
  dayOffsetLabel,
  defaultTargetWeek,
  jstDateTime,
  mondayOf,
  slotsOfWeek,
  slotTimesOfDay,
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

  it("形が違う値は変えずに、塾長に知らせる印を付ける", () => {
    expect(promoteGrade("高1")).toEqual({ next: "高1", changed: false, unknown: true });
    expect(promoteGrade("")).toEqual({ next: "", changed: false, unknown: false });
  });
});
