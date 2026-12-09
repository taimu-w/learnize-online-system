/**
 * 予定表（SchedulePage）・授業の編集（LessonEditPage）で使う、表示と空きの計算の補助
 */
import type { BoardLesson, BoardStudent, BoardTeacher, ScheduleBoard } from "../../../../shared/schedule-types";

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

/** 講師がその時間に生徒を受けられるか（シフトの生徒指定も見る）。studentId を省くと「シフトを出しているか」だけ */
export function teacherOffers(t: BoardTeacher, startAt: string, studentId?: string) {
  if (t.offByAdmin) return null;
  const s = t.slots.find((x) => x.startAt === startAt);
  if (!s) return null;
  if (studentId) {
    if (s.studentFilter === "ONLY" && !s.studentIds.includes(studentId)) return null;
    if (s.studentFilter === "EXCEPT" && s.studentIds.includes(studentId)) return null;
  }
  return s;
}

/** その時間に、まだ授業が入っていなくて空いている講師（excludeLessonId の授業は無いものとして数える） */
export function freeTeachers(b: ScheduleBoard, startAt: string, excludeLessonId?: string, studentId?: string) {
  const busy = new Set(b.lessons.filter((l) => isActive(l) && l.startAt === startAt && l.id !== excludeLessonId).map((l) => l.teacherId));
  return b.teachers.flatMap((t) => {
    const s = teacherOffers(t, startAt, studentId);
    return s && !busy.has(t.id) ? [{ teacher: t, preferred: s.preferred, filtered: s.studentFilter !== "ALL" }] : [];
  });
}

/** その時間を「行ける」と出していて、まだ授業が入っていない生徒 */
export function freeStudents(b: ScheduleBoard, startAt: string, excludeLessonId?: string): BoardStudent[] {
  const busy = new Set(b.lessons.filter((l) => isActive(l) && l.startAt === startAt && l.id !== excludeLessonId).map((l) => l.studentId));
  return b.students.filter((s) => s.state === "SUBMITTED" && s.availableSlots.includes(startAt) && !busy.has(s.id));
}

/** 希望回数にまだ届いていない生徒の ID */
export function needyStudentIds(b: ScheduleBoard): Set<string> {
  return new Set(b.shortfall.map((s) => s.studentId));
}

/** 生徒の担当講師（教科を問わず） */
export function teachersOfStudent(b: ScheduleBoard, studentId: string): Set<string> {
  return new Set(b.assignments.filter((a) => a.studentId === studentId).map((a) => a.teacherId));
}
