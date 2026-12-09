/**
 * ルームの入退室の記録から、実際の開始・終了と延長を決める（Q41 の回答 2026-12-08: 勤怠に自動で入れる）。
 * DB に依存しない純粋な関数。
 *
 * - 実際の開始（2026-12-08 ユーザーの指示。生徒が遅れて来ることもあるので、生徒の入室は待たない）
 *   - 前の授業が予定どおりに終わったとき: 予定の開始以降で、講師がルームにいた最初の時刻
 *   - 前の授業（同じ講師）が延びたとき: 前の授業の生徒が退室した1分後。そのとき講師がいなければ、講師が来た時刻
 * - 実際の終了 = 講師と生徒の両方がいた最後の時刻（ふつうは生徒の退室。仕様「生徒が退出するまで」）
 * - 開始の遅れ = 実際の開始 − 予定の開始
 * - 延長 = 実際の終了 − (予定の終了 + 開始の遅れ)。遅れて始まった分は延長に数えない
 *   （遅れの分は前の授業の延長として数えているので、二重にならない）
 * - 早く終わっても減らさない（今までどおり、予定の時間が最低）
 */
import { MINUTE_MS } from "../../shared/time.js";

export interface VisitForTimes {
  role: "STUDENT" | "TEACHER" | "ADMIN";
  enteredAt: Date;
  leftAt: Date | null;
}

export interface RoomTimes {
  /** 講師と生徒がそろった時刻（予定の開始より前ならその開始） */
  actualStartAt: Date;
  /** 両方がいた最後の時刻 */
  actualEndAt: Date;
  delayMinutes: number;
  extensionMinutes: number;
  /** どちらかがまだ入室中（終わっていない） */
  ongoing: boolean;
}

type Interval = [number, number];

function merge(list: Interval[]): Interval[] {
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const s = Math.max(a[i]![0], b[j]![0]);
    const e = Math.min(a[i]![1], b[j]![1]);
    if (s < e) out.push([s, e]);
    if (a[i]![1] < b[j]![1]) i++;
    else j++;
  }
  return out;
}

/** 前の授業の生徒が退室してから、次の授業を始めたとみなすまでの時間 */
export const NEXT_LESSON_GAP_MS = MINUTE_MS;

/**
 * 実際の開始（講師がいれば始まり。生徒の入室は待たない）。
 * prevStudentLeftAt: 同じ講師の前の授業が延びたときの、前の授業の生徒の退室時刻（延びていなければ null）
 */
export function actualStartOf(lesson: { startAt: Date }, visits: VisitForTimes[], now: Date, prevStudentLeftAt: Date | null = null): Date | null {
  let earliest = lesson.startAt.getTime();
  if (prevStudentLeftAt) earliest = Math.max(earliest, prevStudentLeftAt.getTime() + NEXT_LESSON_GAP_MS);
  if (earliest > now.getTime()) return null;
  const teacher = intervalsOf(visits, "TEACHER", now);
  const hit = teacher.find(([, e]) => e > earliest);
  if (!hit) return null;
  const start = Math.max(hit[0], earliest);
  return start <= now.getTime() ? new Date(start) : null;
}

const intervalsOf = (visits: VisitForTimes[], role: VisitForTimes["role"], now: Date) =>
  merge(visits.filter((v) => v.role === role).map((v) => [v.enteredAt.getTime(), (v.leftAt ?? now).getTime()] as Interval));

/** 講師と生徒が同時にいたことが無ければ null（ルームを使っていない → 講師の入力を使う） */
export function roomTimes(lesson: { startAt: Date; endAt: Date }, visits: VisitForTimes[], now: Date, prevStudentLeftAt: Date | null = null): RoomTimes | null {
  const both = intersect(intervalsOf(visits, "TEACHER", now), intervalsOf(visits, "STUDENT", now));
  const startAt = actualStartOf(lesson, visits, now, prevStudentLeftAt);
  if (!startAt) return null;
  const actualStart = startAt.getTime();
  // 始まった後に、講師と生徒の両方がいた最後の時刻が終わり
  const after = both.filter(([, e]) => e > actualStart);
  if (after.length === 0) return null;
  const actualEnd = after[after.length - 1]![1];
  const start = lesson.startAt.getTime();
  const delayMinutes = Math.max(0, Math.round((actualStart - start) / MINUTE_MS));
  const shiftedEnd = lesson.endAt.getTime() + delayMinutes * MINUTE_MS;
  const extensionMinutes = Math.max(0, Math.round((actualEnd - shiftedEnd) / MINUTE_MS));
  const ongoing = visits.some((v) => v.role !== "ADMIN" && v.leftAt === null);
  return { actualStartAt: new Date(actualStart), actualEndAt: new Date(actualEnd), delayMinutes, extensionMinutes, ongoing };
}

export interface LessonForPrev {
  id: string;
  teacherId: string;
  startAt: Date;
  endAt: Date;
  visits: VisitForTimes[];
}

/**
 * 同じ講師の前の授業が延びていたら、その生徒の最後の退室時刻（まだいれば今）。延びていなければ null。
 * 前の授業 = 同じ講師で、この授業の開始までに予定の終わる授業のうち、いちばん遅く終わるもの
 */
export function prevStudentLeftAt(lesson: { id: string; teacherId: string; startAt: Date }, candidates: LessonForPrev[], now: Date): Date | null {
  let prev: LessonForPrev | null = null;
  for (const c of candidates) {
    if (c.id === lesson.id || c.teacherId !== lesson.teacherId) continue;
    if (c.endAt > lesson.startAt || c.startAt >= lesson.startAt) continue;
    if (!prev || c.endAt > prev.endAt) prev = c;
  }
  if (!prev) return null;
  const students = prev.visits.filter((v) => v.role === "STUDENT");
  if (students.length === 0) return null;
  const left = Math.max(...students.map((v) => (v.leftAt ?? now).getTime()));
  return left > prev.endAt.getTime() ? new Date(left) : null;
}
