import { describe, expect, it } from "vitest";
import { slotSections } from "../src/web/slot-sections.js";
import { slotsOfWeek } from "../src/shared/time.js";

const DEFAULT = { lessonWeekdays: [1, 2, 3, 4, 5, 6], dayStartTime: "17:00", dayEndTime: "21:30", slotMinutes: 30 };
const WEEK = "2026-12-14";

describe("表の午前・午後の分け方", () => {
  it("午後だけなら分けない（いままでと同じ1つの表）", () => {
    const secs = slotSections(slotsOfWeek(WEEK, DEFAULT));
    expect(secs).toHaveLength(1);
    expect(secs[0]).toMatchObject({ key: "all", label: "", totalDays: 6 });
    expect(secs[0]!.rows.every((r) => !r.gapBefore)).toBe(true);
  });

  it("土曜だけ午前もあるときは、午前（土曜の列だけ）と午後に分ける", () => {
    const slots = slotsOfWeek(WEEK, { ...DEFAULT, weekdayTimeRanges: { "6": [{ start: "10:00", end: "12:00" }, { start: "17:00", end: "21:30" }] } });
    const [am, pm] = slotSections(slots);
    expect(am).toMatchObject({ key: "am", label: "午前", days: ["2026-12-19"], totalDays: 6 });
    expect(am!.rows.map((r) => r.time)).toEqual(["10:00", "10:30", "11:00", "11:30"]);
    expect(pm).toMatchObject({ key: "pm", label: "午後" });
    expect(pm!.days).toHaveLength(6);
    expect(pm!.at("2026-12-19", "17:00")).toBeDefined();
    expect(pm!.at("2026-12-14", "10:00")).toBeUndefined();
  });

  it("月曜だけ早めからのときは分けず、月曜だけ上の行に枠がある", () => {
    const slots = slotsOfWeek(WEEK, { ...DEFAULT, weekdayTimeRanges: { "1": [{ start: "16:00", end: "21:30" }] } });
    const secs = slotSections(slots);
    expect(secs).toHaveLength(1);
    expect(secs[0]!.rows[0]!.time).toBe("16:00");
    expect(secs[0]!.at("2026-12-14", "16:00")).toBeDefined();
    expect(secs[0]!.at("2026-12-15", "16:00")).toBeUndefined();
  });

  it("どの曜日にも枠の無い時間の前に区切りを入れる", () => {
    const slots = slotsOfWeek(WEEK, { ...DEFAULT, weekdayTimeRanges: { "6": [{ start: "13:00", end: "15:00" }, { start: "17:00", end: "21:30" }] } });
    const [sec] = slotSections(slots);
    const gaps = sec!.rows.filter((r) => r.gapBefore).map((r) => r.time);
    expect(gaps).toEqual(["17:00"]);
  });
});
