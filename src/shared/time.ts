/**
 * 日本時間（Asia/Tokyo）の計算。
 * 日本には夏時間がないので、UTC+9時間の固定で計算する。
 * 「日付キー」は日本時間の日付を "YYYY-MM-DD" で表したもの。
 */
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const WEEKDAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"] as const;

export interface JstParts {
  dateKey: string;
  year: number;
  month: number;
  day: number;
  /** 0=日 … 6=土 */
  weekday: number;
  hour: number;
  minute: number;
}

export function toJst(date: Date): JstParts {
  const d = new Date(date.getTime() + JST_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    dateKey: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    year,
    month,
    day,
    weekday: d.getUTCDay(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

/** "HH:mm" を分に。形が違えば null */
export function parseHHMM(s: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function formatHHMM(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** 日付キーと時刻（"HH:mm"）から、その瞬間の Date を作る */
export function jstDateTime(dateKey: string, hhmm: string): Date {
  const minutes = parseHHMM(hhmm);
  if (minutes === null) throw new Error(`時刻の形が違います: ${hhmm}`);
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) - JST_OFFSET_MS + minutes * 60 * 1000);
}

export function addDays(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function weekdayOf(dateKey: string): number {
  return new Date(`${dateKey}T00:00:00Z`).getUTCDay();
}

/** その日を含む週の月曜（日付キー） */
export function mondayOf(dateKey: string): string {
  const wd = weekdayOf(dateKey);
  return addDays(dateKey, wd === 0 ? -6 : 1 - wd);
}

/**
 * いま調整の対象にする週（の月曜）。
 * 月曜はその週（朝に確定するため）、火〜日は次の週。
 */
export function defaultTargetWeek(now: Date): string {
  const { dateKey, weekday } = toJst(now);
  return weekday === 1 ? dateKey : addDays(mondayOf(dateKey), 7);
}

/** 対象週の月曜から dayOffset 日ずらした日の、指定の時刻 */
export function weekPoint(weekStart: string, dayOffset: number, hhmm: string): Date {
  return jstDateTime(addDays(weekStart, dayOffset), hhmm);
}

/** 日のずれ（対象週の月曜 = 0）の表示名。例: -2 → 「前の週の土曜」 */
export function dayOffsetLabel(offset: number): string {
  const wd = WEEKDAY_LABELS[(((1 + offset) % 7) + 7) % 7];
  if (offset === 0) return "その週の月曜";
  if (offset < 0 && offset >= -7) return `前の週の${wd}曜`;
  return `${offset}日`;
}

export interface SlotSettings {
  lessonWeekdays: number[];
  dayStartTime: string;
  dayEndTime: string;
  slotMinutes: number;
}

/** 1日の枠の開始時刻（"HH:mm"）の一覧。例: 17:00〜21:30、30分 → 9枠 */
export function slotTimesOfDay(s: Pick<SlotSettings, "dayStartTime" | "dayEndTime" | "slotMinutes">): string[] {
  const start = parseHHMM(s.dayStartTime);
  const end = parseHHMM(s.dayEndTime);
  if (start === null || end === null || s.slotMinutes <= 0) return [];
  const times: string[] = [];
  for (let t = start; t + s.slotMinutes <= end; t += s.slotMinutes) times.push(formatHHMM(t));
  return times;
}

/** 対象週の授業の枠（開始日時）の一覧 */
export function slotsOfWeek(weekStart: string, s: SlotSettings): { dateKey: string; time: string; startAt: Date }[] {
  const times = slotTimesOfDay(s);
  const result: { dateKey: string; time: string; startAt: Date }[] = [];
  for (let i = 0; i < 7; i++) {
    const dateKey = addDays(weekStart, i);
    if (!s.lessonWeekdays.includes(weekdayOf(dateKey))) continue;
    for (const time of times) result.push({ dateKey, time, startAt: jstDateTime(dateKey, time) });
  }
  return result;
}
