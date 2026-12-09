/**
 * 予定表（SchedulePage）・授業の編集（LessonEditPage）で使う、表示と空きの計算の補助
 */
import type { BoardLesson, BoardStudent, BoardTeacher, ScheduleBoard } from "../../../../shared/schedule-types";
import { coveredBy, jstHHMM, MINUTE_MS, overlaps } from "../../../../shared/time";

/** 「仮」か「確定」の授業（欠席・取消は数えない） */
export const isActive = (l: BoardLesson) => l.status === "TENTATIVE" || l.status === "CONFIRMED";

export const WEEK_STATUS_LABEL = { OPEN: "受付中（まだ自動調整していません）", AUTO_SCHEDULED: "仮（自動調整済み・未確定）", CONFIRMED: "確定済み" } as const;
export const STUDENT_STATE_LABEL = { SUBMITTED: "提出済み", OFF: "今週は休み（本人）", OFF_BY_ADMIN: "今週休み（管理者）", NOT_SUBMITTED: "未提出" } as const;

/** 講師ごとの色（Tailwind はクラス名をそのまま書く必要があるので、組で持つ） */
const COLORS = [
  { chip: "bg-sky-100 text-sky-800 ring-sky-300", bar: "border-l-sky-500", tint: "bg-sky-50", dot: "bg-sky-500" },
  { chip: "bg-violet-100 text-violet-800 ring-violet-300", bar: "border-l-violet-500", tint: "bg-violet-50", dot: "bg-violet-500" },
  { chip: "bg-orange-100 text-orange-800 ring-orange-300", bar: "border-l-orange-500", tint: "bg-orange-50", dot: "bg-orange-500" },
  { chip: "bg-teal-100 text-teal-800 ring-teal-300", bar: "border-l-teal-500", tint: "bg-teal-50", dot: "bg-teal-500" },
  { chip: "bg-rose-100 text-rose-800 ring-rose-300", bar: "border-l-rose-500", tint: "bg-rose-50", dot: "bg-rose-500" },
  { chip: "bg-lime-100 text-lime-800 ring-lime-300", bar: "border-l-lime-500", tint: "bg-lime-50", dot: "bg-lime-500" },
  { chip: "bg-fuchsia-100 text-fuchsia-800 ring-fuchsia-300", bar: "border-l-fuchsia-500", tint: "bg-fuchsia-50", dot: "bg-fuchsia-500" },
  { chip: "bg-indigo-100 text-indigo-800 ring-indigo-300", bar: "border-l-indigo-500", tint: "bg-indigo-50", dot: "bg-indigo-500" },
];
export type TeacherColor = (typeof COLORS)[number];

/**
 * 表で使う名前・色をまとめたもの。
 * 名前は短く（姓だけ）。同じ姓の人がいるときは姓名で出す。
 */
export function makeLabels(b: ScheduleBoard) {
  const short = (people: { id: string; name: string }[]) => {
    const fam = (n: string) => n.split(/\s+/)[0] ?? n;
    const count = new Map<string, number>();
    people.forEach((p) => count.set(fam(p.name), (count.get(fam(p.name)) ?? 0) + 1));
    return new Map(people.map((p) => [p.id, count.get(fam(p.name))! > 1 ? p.name.replace(/\s+/g, "") : fam(p.name)]));
  };
  const teacherShort = short(b.teachers);
  const studentShort = short(b.students);
  const color = new Map(b.teachers.map((t, i) => [t.id, COLORS[i % COLORS.length]!]));
  const full = new Map<string, string>();
  b.students.forEach((s) => full.set(s.id, `${s.loginCode} ${s.name}`));
  b.teachers.forEach((t) => full.set(t.id, `${t.loginCode} ${t.name}`));
  b.subjects.forEach((s) => full.set(s.id, s.name));
  return {
    /** ID と姓名（例: 01 生徒 1）。教科は教科名 */
    full: (id: string) => full.get(id) ?? "?",
    teacher: (id: string) => teacherShort.get(id) ?? "?",
    student: (id: string) => studentShort.get(id) ?? "?",
    color: (teacherId: string): TeacherColor => color.get(teacherId) ?? COLORS[0]!,
  };
}
export type Labels = ReturnType<typeof makeLabels>;

/** 枠の終わり（ISO） */
export const slotEndOf = (b: ScheduleBoard, startAt: string) => new Date(Date.parse(startAt) + b.slotMinutes * MINUTE_MS).toISOString();

/** 授業がその枠と重なるか（自由な時間帯の授業は、重なる枠すべてに出る） */
export const inSlot = (b: ScheduleBoard, l: BoardLesson, slotStartAt: string) => overlaps(l.startAt, l.endAt, slotStartAt, slotEndOf(b, slotStartAt));

/** 授業が枠とそろっていない（開始か長さが違う）なら、その時間帯の文字（例: 17:15〜18:05）。そろっていれば null */
export function offSlotTime(b: ScheduleBoard, l: { startAt: string; endAt: string }): string | null {
  const aligned = b.slots.some((s) => s.startAt === l.startAt) && Date.parse(l.endAt) - Date.parse(l.startAt) === b.slotMinutes * MINUTE_MS;
  return aligned ? null : `${jstHHMM(l.startAt)}〜${jstHHMM(l.endAt)}`;
}

/** 時間: 枠の開始（ISO）か、自由な時間帯（開始と終わり） */
export type When = string | { startAt: string; endAt: string };
const spanOf = (b: ScheduleBoard, when: When) => (typeof when === "string" ? { startAt: when, endAt: slotEndOf(b, when) } : when);

/** 提出した枠をつないだ範囲に、その時間帯がすき間なく入るか。入るなら重なる枠を返す */
function coveringSlots<T extends { startAt: string }>(b: ScheduleBoard, slots: T[], span: { startAt: string; endAt: string }): T[] | null {
  const hit = slots.filter((x) => overlaps(x.startAt, slotEndOf(b, x.startAt), span.startAt, span.endAt));
  return coveredBy(hit.map((x) => ({ start: x.startAt, end: slotEndOf(b, x.startAt) })), span.startAt, span.endAt) ? hit : null;
}

/**
 * 講師がその時間に生徒を受けられるか（シフトの生徒指定も見る）。studentId を省くと「シフトを出しているか」だけ。
 * 自由な時間帯は、重なる枠をすべて出していれば受けられる（希望は、重なる枠がすべて希望のとき）
 */
export function teacherOffers(b: ScheduleBoard, t: BoardTeacher, when: When, studentId?: string) {
  if (t.offByAdmin) return null;
  const hit = coveringSlots(b, t.slots, spanOf(b, when));
  if (!hit || hit.length === 0) return null;
  if (studentId) {
    for (const s of hit) {
      if (s.studentFilter === "ONLY" && !s.studentIds.includes(studentId)) return null;
      if (s.studentFilter === "EXCEPT" && s.studentIds.includes(studentId)) return null;
    }
  }
  return { preferred: hit.every((s) => s.preferred), filtered: hit.some((s) => s.studentFilter !== "ALL") };
}

/** その時間に授業が入っている人（excludeLessonId の授業は無いものとして数える） */
function busyIn(b: ScheduleBoard, when: When, excludeLessonId: string | undefined, who: "teacherId" | "studentId") {
  const span = spanOf(b, when);
  return new Set(b.lessons.filter((l) => isActive(l) && l.id !== excludeLessonId && overlaps(l.startAt, l.endAt, span.startAt, span.endAt)).map((l) => l[who]));
}

/** その時間に、まだ授業が入っていなくて空いている講師（excludeLessonId の授業は無いものとして数える） */
export function freeTeachers(b: ScheduleBoard, when: When, excludeLessonId?: string, studentId?: string) {
  const busy = busyIn(b, when, excludeLessonId, "teacherId");
  return b.teachers.flatMap((t) => {
    const s = teacherOffers(b, t, when, studentId);
    return s && !busy.has(t.id) ? [{ teacher: t, preferred: s.preferred, filtered: s.filtered }] : [];
  });
}

/** その時間を「行ける」と出していて、まだ授業が入っていない生徒 */
export function freeStudents(b: ScheduleBoard, when: When, excludeLessonId?: string): BoardStudent[] {
  const busy = busyIn(b, when, excludeLessonId, "studentId");
  const span = spanOf(b, when);
  return b.students.filter(
    (s) => s.state === "SUBMITTED" && !busy.has(s.id) && !!coveringSlots(b, s.availableSlots.map((startAt) => ({ startAt })), span)?.length,
  );
}

/** 希望回数にまだ届いていない生徒の ID */
export function needyStudentIds(b: ScheduleBoard): Set<string> {
  return new Set(b.shortfall.map((s) => s.studentId));
}

/** 生徒の担当講師（教科を問わず） */
export function teachersOfStudent(b: ScheduleBoard, studentId: string): Set<string> {
  return new Set(b.assignments.filter((a) => a.studentId === studentId).map((a) => a.teacherId));
}
