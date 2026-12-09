/**
 * 管理者の予定表: 週の表示、自動調整の実行、授業の追加・変更・取消、週の確定。
 * 確定後の変更は通知する。仕様は docs/spec/06-confirm-and-changes.md
 */
import type { Db } from "../db.js";
import { weekContext } from "../submission/context.js";
import { fullName } from "../../shared/names.js";
import { getOrCreateWeek, weekKey } from "../admin/weeks.js";
import { buildSchedulerInput } from "../scheduler/build-input.js";
import { autoSchedule } from "../../scheduler/index.js";
import type {
  BoardLesson,
  LessonCheck,
  LessonDraft,
  ScheduleBoard,
  StudentWeekState,
} from "../../shared/schedule-types.js";
import { AppError } from "../errors.js";
import { MINUTE_MS } from "../../shared/time.js";
import { SUBJECT_ORDER } from "../admin/subjects.js";

/** 日程の操作ができないとき（409）。授業の確認の結果 check があれば一緒に返す */
export class ScheduleError extends AppError {
  constructor(
    message: string,
    readonly check?: LessonCheck,
  ) {
    super(message, 409, "SCHEDULE");
  }

  override body() {
    return { ...super.body(), check: this.check };
  }
}

/** 枠を占める状態（欠席・取消の授業は枠を占めない） */
const ACTIVE = ["TENTATIVE", "CONFIRMED"] as const;
const isActive = (status: string) => (ACTIVE as readonly string[]).includes(status);

/** 授業の終わり（開始から1枠分） */
const endOf = (start: Date, slotMinutes: number) => new Date(start.getTime() + slotMinutes * MINUTE_MS);

/** 週の提出・担当・授業をまとめて読む */
async function loadWeek(db: Db, weekStart: string) {
  const wc = await weekContext(db, weekStart);
  const weekId = wc.week?.id ?? "";
  const [teachers, students, subjects, assignments, tSubs, sSubs, offs, lessons] = await Promise.all([
    db.user.findMany({ where: { role: "TEACHER" }, orderBy: { loginCode: "asc" } }),
    db.user.findMany({ where: { role: "STUDENT" }, orderBy: { loginCode: "asc" } }),
    db.subject.findMany({ orderBy: SUBJECT_ORDER }),
    db.assignment.findMany(),
    db.teacherSubmission.findMany({ where: { weekId }, include: { slots: { include: { students: true } } } }),
    db.studentSubmission.findMany({ where: { weekId }, include: { slots: true, requests: true } }),
    db.weekOff.findMany({ where: { weekId } }),
    db.lesson.findMany({ where: { weekId }, orderBy: [{ startAt: "asc" }] }),
  ]);
  return { wc, weekId, teachers, students, subjects, assignments, tSubs, sSubs, offIds: new Set(offs.map((o) => o.userId)), lessons };
}
type WeekData = Awaited<ReturnType<typeof loadWeek>>;

/**
 * 管理者が手で入れる授業を確かめる。
 * 保存を止める: 講師・生徒の重複、部屋数、同じ日に同じ教科2回、担当でない講師、週の上限、授業の時間でない
 * 警告だけ: 講師・生徒が提出していない時間、希望回数より多い、講師の生徒指定に反する
 */
function checkDraft(d: WeekData, draft: LessonDraft, excludeId?: string): LessonCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const s = d.wc.settings;
  const slot = d.wc.slots.find((x) => x.startAt === draft.startAt);
  const student = d.students.find((u) => u.id === draft.studentId);
  const teacher = d.teachers.find((u) => u.id === draft.teacherId);
  const subject = d.subjects.find((x) => x.id === draft.subjectId);
  if (!slot) errors.push("授業の曜日・時間帯の枠ではありません");
  if (!student) errors.push("生徒が見つかりません");
  if (!teacher) errors.push("講師が見つかりません");
  if (!subject) errors.push("教科が見つかりません");
  if (errors.length) return { errors, warnings };

  const others = d.lessons.filter((l) => l.id !== excludeId && isActive(l.status));
  const at = (l: { startAt: Date }) => l.startAt.toISOString();
  const sameSlot = others.filter((l) => at(l) === draft.startAt);
  if (sameSlot.some((l) => l.teacherId === draft.teacherId)) errors.push("講師がこの時間に別の授業をしています");
  if (sameSlot.some((l) => l.studentId === draft.studentId)) errors.push("生徒がこの時間に別の授業を受けています");
  if (sameSlot.length >= s.maxParallelLessons) errors.push(`この時間はすでに${s.maxParallelLessons}部屋使っています`);
  const sameSubject = others.filter((l) => l.studentId === draft.studentId && l.subjectId === draft.subjectId);
  if (sameSubject.some((l) => d.wc.slots.find((x) => x.startAt === at(l))?.dateKey === slot!.dateKey))
    errors.push(`この生徒は同じ日に${subject!.name}の授業があります`);
  if (!d.assignments.some((a) => a.studentId === draft.studentId && a.subjectId === draft.subjectId && a.teacherId === draft.teacherId))
    errors.push(`この講師はこの生徒の${subject!.name}の担当ではありません`);
  if (sameSubject.length + 1 > s.maxWeeklyPerSubject)
    errors.push(`${subject!.name}は週${s.maxWeeklyPerSubject}回までです`);

  // 警告
  const tSub = d.tSubs.find((x) => x.teacherId === draft.teacherId);
  const tSlot = tSub?.submittedAt ? tSub.slots.find((x) => x.startAt.toISOString() === draft.startAt) : undefined;
  if (d.offIds.has(draft.teacherId)) warnings.push("講師は今週休み（管理者の設定）です");
  if (!tSlot) warnings.push("講師が提出していない時間です");
  else {
    const listed = tSlot.students.some((x) => x.studentId === draft.studentId);
    if ((tSlot.studentFilter === "ONLY" && !listed) || (tSlot.studentFilter === "EXCEPT" && listed))
      warnings.push("講師の生徒指定（この生徒のみ／この生徒以外）に合いません");
  }
  const sSub = d.sSubs.find((x) => x.studentId === draft.studentId);
  if (d.offIds.has(draft.studentId)) warnings.push("生徒は今週休み（管理者の設定）です");
  else if (!sSub?.submittedAt) warnings.push("生徒は予定を提出していません");
  else if (sSub.isOff) warnings.push("生徒は「今週は休み」を提出しています");
  else if (!sSub.slots.some((x) => x.startAt.toISOString() === draft.startAt)) warnings.push("生徒が行ける時間に入っていません");
  if (subject!.autoSchedule && sSub?.submittedAt && !sSub.isOff) {
    const requested = sSub.requests.find((r) => r.subjectId === draft.subjectId)?.count ?? 0;
    if (sameSubject.length + 1 > requested) warnings.push(`生徒の希望回数（${requested}回）より多くなります`);
  }
  return { errors, warnings };
}

function studentState(d: WeekData, studentId: string): StudentWeekState {
  if (d.offIds.has(studentId)) return "OFF_BY_ADMIN";
  const sub = d.sSubs.find((x) => x.studentId === studentId);
  if (!sub?.submittedAt) return "NOT_SUBMITTED";
  return sub.isOff ? "OFF" : "SUBMITTED";
}

export async function getBoard(db: Db, weekStart: string): Promise<ScheduleBoard> {
  const d = await loadWeek(db, weekStart);
  const lessons: BoardLesson[] = d.lessons.map((l) => ({
    id: l.id,
    startAt: l.startAt.toISOString(),
    studentId: l.studentId,
    subjectId: l.subjectId,
    teacherId: l.teacherId,
    kind: l.kind,
    status: l.status,
    warnings: isActive(l.status)
      ? checkDraft(d, { weekStart, startAt: l.startAt.toISOString(), studentId: l.studentId, subjectId: l.subjectId, teacherId: l.teacherId }, l.id).warnings
      : [],
  }));

  const unmet: ScheduleBoard["unmet"] = [];
  const shortfall: ScheduleBoard["shortfall"] = [];
  for (const st of d.students) {
    if (studentState(d, st.id) !== "SUBMITTED") continue;
    const sub = d.sSubs.find((x) => x.studentId === st.id)!;
    for (const r of sub.requests) {
      const subj = d.subjects.find((x) => x.id === r.subjectId);
      if (!subj?.autoSchedule || r.count <= 0) continue;
      if (!d.assignments.some((a) => a.studentId === st.id && a.subjectId === r.subjectId)) continue;
      const requested = Math.min(r.count, d.wc.settings.maxWeeklyPerSubject);
      const assigned = d.lessons.filter((l) => isActive(l.status) && l.studentId === st.id && l.subjectId === r.subjectId).length;
      if (assigned === 0) unmet.push({ studentId: st.id, subjectId: r.subjectId });
      if (assigned < requested) shortfall.push({ studentId: st.id, subjectId: r.subjectId, requested, assigned });
    }
  }

  return {
    weekStart,
    status: d.wc.week?.status ?? "OPEN",
    maxParallel: d.wc.settings.maxParallelLessons,
    slots: d.wc.slots,
    subjects: d.subjects.map(({ id, name, autoSchedule }) => ({ id, name, autoSchedule })),
    teachers: d.teachers.map((t) => {
      const sub = d.tSubs.find((x) => x.teacherId === t.id);
      return {
        id: t.id,
        loginCode: t.loginCode,
        name: fullName(t),
        offByAdmin: d.offIds.has(t.id),
        submitted: !!sub?.submittedAt,
        slots: sub?.submittedAt
          ? sub.slots.map((x) => ({
              startAt: x.startAt.toISOString(),
              preferred: x.preference === "PREFERRED",
              studentFilter: x.studentFilter,
              studentIds: x.students.map((y) => y.studentId),
            }))
          : [],
        messageToAdmin: sub?.messageToAdmin ?? "",
      };
    }),
    students: d.students.map((st) => {
      const sub = d.sSubs.find((x) => x.studentId === st.id);
      const state = studentState(d, st.id);
      return {
        id: st.id,
        loginCode: st.loginCode,
        name: fullName(st),
        state,
        availableSlots: state === "SUBMITTED" ? sub!.slots.map((x) => x.startAt.toISOString()) : [],
        requests: state === "SUBMITTED" ? sub!.requests.map((r) => ({ subjectId: r.subjectId, count: r.count })) : [],
        messageToAdmin: sub?.submittedAt ? sub.messageToAdmin : "",
      };
    }),
    assignments: d.assignments.map(({ studentId, subjectId, teacherId }) => ({ studentId, subjectId, teacherId })),
    lessons,
    unmet,
    shortfall,
  };
}

/** 自動調整を実行する。「仮」のリフレクションは作り直す（手で直した分も消える）。確定後はできない */
export async function runAutoSchedule(db: Db, weekStart: string) {
  const week = await getOrCreateWeek(db, weekStart);
  if (week.status === "CONFIRMED") throw new ScheduleError("この週はすでに確定しています");
  await db.lesson.deleteMany({ where: { weekId: week.id, kind: "REFLECTION", status: "TENTATIVE" } });
  const { input } = await buildSchedulerInput(db, weekStart);
  const result = await autoSchedule(input);
  const { settings } = await weekContext(db, weekStart);
  await db.$transaction([
    db.lesson.createMany({
      data: result.lessons.map((l) => ({
        weekId: week.id,
        startAt: new Date(l.slotId),
        endAt: endOf(new Date(l.slotId), settings.slotMinutes),
        studentId: l.studentId,
        subjectId: l.subjectId,
        teacherId: l.teacherId,
        kind: "REFLECTION" as const,
        status: "TENTATIVE" as const,
      })),
    }),
    db.week.update({ where: { id: week.id }, data: { status: "AUTO_SCHEDULED" } }),
  ]);
  return { created: result.lessons.length, unmetFirst: result.unmetFirst.length };
}

export async function checkLesson(db: Db, draft: LessonDraft, excludeId?: string): Promise<LessonCheck> {
  return checkDraft(await loadWeek(db, draft.weekStart), draft, excludeId);
}

/** 授業を追加する。確定済みの週なら「確定」、それ以外は「仮」で入れる */
export async function createLesson(db: Db, draft: LessonDraft) {
  const week = await getOrCreateWeek(db, draft.weekStart);
  const d = await loadWeek(db, draft.weekStart);
  const check = checkDraft(d, draft);
  if (check.errors.length) throw new ScheduleError(check.errors.join(" / "), check);
  const subject = d.subjects.find((s) => s.id === draft.subjectId)!;
  const start = new Date(draft.startAt);
  const lesson = await db.lesson.create({
    data: {
      weekId: week.id,
      startAt: start,
      endAt: endOf(start, d.wc.settings.slotMinutes),
      studentId: draft.studentId,
      subjectId: draft.subjectId,
      teacherId: draft.teacherId,
      // 自動調整の対象の教科はリフレクション、それ以外は手で入れた授業
      kind: subject.autoSchedule ? "REFLECTION" : "MANUAL",
      status: week.status === "CONFIRMED" ? "CONFIRMED" : "TENTATIVE",
    },
  });
  return { id: lesson.id, warnings: check.warnings, lesson };
}

/** 授業を変える（時間・生徒・教科・講師） */
export async function updateLesson(db: Db, id: string, draft: LessonDraft) {
  const existing = await db.lesson.findUnique({ where: { id }, include: { week: true } });
  if (!existing || !existing.week) throw new ScheduleError("授業が見つかりません");
  if (!isActive(existing.status)) throw new ScheduleError("欠席・取消の授業は変更できません");
  const weekStart = weekKey(existing.week.startDate);
  const d = await loadWeek(db, weekStart);
  const check = checkDraft(d, { ...draft, weekStart }, id);
  if (check.errors.length) throw new ScheduleError(check.errors.join(" / "), check);
  const subject = d.subjects.find((s) => s.id === draft.subjectId)!;
  const start = new Date(draft.startAt);
  const after = await db.lesson.update({
    where: { id },
    data: {
      startAt: start,
      endAt: endOf(start, d.wc.settings.slotMinutes),
      studentId: draft.studentId,
      subjectId: draft.subjectId,
      teacherId: draft.teacherId,
      kind: existing.kind === "SPECIAL" ? "SPECIAL" : subject.autoSchedule ? "REFLECTION" : "MANUAL",
    },
  });
  return { id, warnings: check.warnings, before: existing, after };
}

/** 授業を消す。確定前は削除、確定後は「取消」にする（記録を残す） */
export async function deleteLesson(db: Db, id: string) {
  const lesson = await db.lesson.findUnique({ where: { id } });
  if (!lesson) throw new ScheduleError("授業が見つかりません");
  if (!isActive(lesson.status)) throw new ScheduleError("欠席・取消の授業は消せません");
  if (lesson.status === "TENTATIVE") await db.lesson.delete({ where: { id } });
  else await db.lesson.update({ where: { id }, data: { status: "CANCELLED" } });
  return lesson;
}

/** 週を確定する。「仮」の授業をすべて「確定」にする */
export async function confirmWeek(db: Db, weekStart: string) {
  const week = await getOrCreateWeek(db, weekStart);
  if (week.status === "CONFIRMED") throw new ScheduleError("この週はすでに確定しています");
  const [updated] = await db.$transaction([
    db.lesson.updateMany({ where: { weekId: week.id, status: "TENTATIVE" }, data: { status: "CONFIRMED" } }),
    db.week.update({ where: { id: week.id }, data: { status: "CONFIRMED" } }),
  ]);
  return { confirmed: updated.count, weekId: week.id };
}
