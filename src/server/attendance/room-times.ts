/**
 * ルームの入退室の記録から、実際の開始・終了と延長を決める（Q41 の回答 2026-12-08: 勤怠に自動で入れる）。
 * DB に依存しない純粋な関数。
 *
 * - 実際の開始 = 予定の開始以降で、講師と生徒の両方がルームにそろった時刻
 *   （前の授業が延びて講師が遅れて来たときは、その分だけ開始が遅れる）
 * - 実際の終了 = 講師と生徒の両方がいた最後の時刻（ふつうは生徒の退室。仕様「生徒が退出するまで」）
 * - 開始の遅れ = 実際の開始 − 予定の開始
 * - 延長 = 実際の終了 − (予定の終了 + 開始の遅れ)。遅れて始まった分は延長に数えない
 *   （遅れの分は前の授業の延長として数えているので、二重にならない）
 * - 早く終わっても減らさない（今までどおり、予定の時間が最低）
 */
const MIN = 60_000;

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

/** 講師と生徒が同時にいたことが無ければ null（ルームを使っていない → 講師の入力を使う） */
export function roomTimes(lesson: { startAt: Date; endAt: Date }, visits: VisitForTimes[], now: Date): RoomTimes | null {
  const toIntervals = (role: VisitForTimes["role"]) =>
    merge(visits.filter((v) => v.role === role).map((v) => [v.enteredAt.getTime(), (v.leftAt ?? now).getTime()] as Interval));
  const both = intersect(toIntervals("TEACHER"), toIntervals("STUDENT"));
  // 予定の開始より前にそろった分は数えない
  const start = lesson.startAt.getTime();
  const after = both.map(([s, e]) => [Math.max(s, start), e] as Interval).filter(([s, e]) => s < e);
  if (after.length === 0) return null;
  const actualStart = after[0]![0];
  const actualEnd = after[after.length - 1]![1];
  const delayMinutes = Math.max(0, Math.round((actualStart - start) / MIN));
  const shiftedEnd = lesson.endAt.getTime() + delayMinutes * MIN;
  const extensionMinutes = Math.max(0, Math.round((actualEnd - shiftedEnd) / MIN));
  const ongoing = visits.some((v) => v.role !== "ADMIN" && v.leftAt === null);
  return { actualStartAt: new Date(actualStart), actualEndAt: new Date(actualEnd), delayMinutes, extensionMinutes, ongoing };
}
