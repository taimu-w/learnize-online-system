/**
 * 日本時間（Asia/Tokyo）の計算。
 * 日本には夏時間がないので、UTC+9時間の固定で計算する。
 * 「日付キー」は日本時間の日付を "YYYY-MM-DD" で表したもの。
 */
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** 日付キー "YYYY-MM-DD" の形 */
export const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 月キー "YYYY-MM" の形 */
export const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const pad2 = (n: number) => String(n).padStart(2, "0");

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
    dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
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

/** 分を "HH:mm" に。例: 1050 → "17:30" */
export function formatHHMM(minutes: number): string {
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/** その瞬間の日本時間の時刻 "HH:mm"（ISO文字列も受け取る） */
export function jstHHMM(at: Date | string): string {
  const p = toJst(typeof at === "string" ? new Date(at) : at);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** 日付キーを、その日の UTC 0時の Date に（DB の日付だけの列 @db.Date に使う。例: 週の開始日） */
export function dateKeyToDate(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00Z`);
}

/** その瞬間の日本時間の月キー "YYYY-MM" */
export function jstMonthKey(at: Date): string {
  return toJst(at).dateKey.slice(0, 7);
}

/** 月キーを n か月ずらす。例: ("2026-12", 1) → "2027-01" */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

/** 月の初めの瞬間（日本時間の1日 0:00） */
export function jstMonthStart(month: string): Date {
  return jstDayStart(`${month}-01`);
}

/** 月の初日と末日の日付キー */
export function monthDateRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: addDays(`${shiftMonth(month, 1)}-01`, -1) };
}

/** 日付キーと時刻（"HH:mm"）から、その瞬間の Date を作る */
export function jstDateTime(dateKey: string, hhmm: string): Date {
  const minutes = parseHHMM(hhmm);
  if (minutes === null) throw new Error(`時刻の形が違います: ${hhmm}`);
  return new Date(dateKeyToDate(dateKey).getTime() - JST_OFFSET_MS + minutes * MINUTE_MS);
}

/** その日の始まり（日本時間の 0:00）。期間の検索は [jstDayStart(from), jstDayStart(addDays(to, 1))) にする */
export function jstDayStart(dateKey: string): Date {
  return jstDateTime(dateKey, "00:00");
}

export function addDays(dateKey: string, days: number): string {
  return new Date(dateKeyToDate(dateKey).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

export function weekdayOf(dateKey: string): number {
  return dateKeyToDate(dateKey).getUTCDay();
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

/** 授業の時間帯（最初の枠の開始 〜 最後の枠の終了、"HH:mm"） */
export interface TimeRange {
  start: string;
  end: string;
}

/**
 * 曜日ごとの時間帯（いつもと違う曜日だけ）。キーは曜日の番号（"0"=日 … "6"=土）。
 * 1つの曜日に時間帯を複数持てる（例: 土曜は 10:00〜12:00 と 17:00〜21:30）
 */
export type WeekdayTimeRanges = Partial<Record<string, TimeRange[]>>;

export interface SlotSettings {
  lessonWeekdays: number[];
  /** いつもの時間帯（曜日ごとの指定が無い曜日に使う） */
  dayStartTime: string;
  dayEndTime: string;
  slotMinutes: number;
  /** 曜日ごとの時間帯。無い曜日は、いつもの時間帯 */
  weekdayTimeRanges?: WeekdayTimeRanges;
}

/** その曜日に、いつもと違う時間帯の指定があるか */
export function hasWeekdayOverride(s: Pick<SlotSettings, "weekdayTimeRanges">, weekday: number): boolean {
  return (s.weekdayTimeRanges?.[String(weekday)]?.length ?? 0) > 0;
}

/** その曜日の授業の時間帯（開始の早い順）。曜日ごとの指定が無ければ、いつもの時間帯 */
export function timeRangesOfWeekday(s: Omit<SlotSettings, "lessonWeekdays">, weekday: number): TimeRange[] {
  const own = s.weekdayTimeRanges?.[String(weekday)];
  const ranges = own && own.length > 0 ? own : [{ start: s.dayStartTime, end: s.dayEndTime }];
  return [...ranges].sort((a, b) => a.start.localeCompare(b.start));
}

/** 時間帯の中の枠の開始時刻（"HH:mm"）の一覧。例: 17:00〜21:30、30分 → 9枠 */
export function slotTimesOfRange(r: TimeRange, slotMinutes: number): string[] {
  const start = parseHHMM(r.start);
  const end = parseHHMM(r.end);
  if (start === null || end === null || slotMinutes <= 0) return [];
  const times: string[] = [];
  for (let t = start; t + slotMinutes <= end; t += slotMinutes) times.push(formatHHMM(t));
  return times;
}

/** いつもの時間帯の、1日の枠の開始時刻（"HH:mm"）の一覧 */
export function slotTimesOfDay(s: Pick<SlotSettings, "dayStartTime" | "dayEndTime" | "slotMinutes">): string[] {
  return slotTimesOfRange({ start: s.dayStartTime, end: s.dayEndTime }, s.slotMinutes);
}

/** その曜日の枠の開始時刻（"HH:mm"、早い順・重なりなし） */
export function slotTimesOfWeekday(s: Omit<SlotSettings, "lessonWeekdays">, weekday: number): string[] {
  const times = timeRangesOfWeekday(s, weekday).flatMap((r) => slotTimesOfRange(r, s.slotMinutes));
  return [...new Set(times)].sort();
}

/** 対象週の授業の枠（開始日時）の一覧。日付の順、同じ日の中は時刻の順 */
export function slotsOfWeek(weekStart: string, s: SlotSettings): { dateKey: string; time: string; startAt: Date }[] {
  const result: { dateKey: string; time: string; startAt: Date }[] = [];
  for (let i = 0; i < 7; i++) {
    const dateKey = addDays(weekStart, i);
    const wd = weekdayOf(dateKey);
    if (!s.lessonWeekdays.includes(wd)) continue;
    for (const time of slotTimesOfWeekday(s, wd)) result.push({ dateKey, time, startAt: jstDateTime(dateKey, time) });
  }
  return result;
}

const msOf = (x: Date | string | number) => (typeof x === "number" ? x : typeof x === "string" ? Date.parse(x) : x.getTime());

/** 2つの時間帯 [aStart, aEnd) と [bStart, bEnd) が重なるか（端が接するだけなら重ならない） */
export function overlaps(aStart: Date | string | number, aEnd: Date | string | number, bStart: Date | string | number, bEnd: Date | string | number): boolean {
  return msOf(aStart) < msOf(bEnd) && msOf(bStart) < msOf(aEnd);
}

/** 時間帯 [start, end) が、いくつかの時間帯をつないだ範囲にすき間なく入っているか（提出した枠に収まるかの確認） */
export function coveredBy(ranges: { start: Date | string | number; end: Date | string | number }[], start: Date | string | number, end: Date | string | number): boolean {
  let at = msOf(start);
  const goal = msOf(end);
  const sorted = ranges.map((r) => [msOf(r.start), msOf(r.end)] as const).sort((a, b) => a[0] - b[0]);
  for (const [s, e] of sorted) {
    if (at >= goal) break;
    if (s <= at && e > at) at = e;
  }
  return at >= goal;
}
