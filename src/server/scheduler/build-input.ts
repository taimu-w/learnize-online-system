/**
 * DB から自動調整（src/scheduler）の入力を作る。提出していない・休みの人は除き、その理由も返す
 */
import type { Db } from "../db.js";
import { weekContext } from "../submission/context.js";
import { MINUTE_MS, overlaps, toJst } from "../../shared/time.js";
import { specialBusyOfWeek } from "./special-busy.js";
import type { ExistingLesson, SchedulerInput, SchedulerStudent, SchedulerTeacher } from "../../scheduler/index.js";

export type ExcludedReason = "NOT_SUBMITTED" | "OFF" | "OFF_BY_ADMIN";

/**
 * データベースの提出内容から、自動調整の入力を作る。
 * - 枠: 設定の曜日・時間帯から作った対象週の枠（id は開始日時のISO文字列）
 * - 講師: シフトを提出した講師（管理者が今週休みにした講師は除く）
 * - 生徒: 予定を提出した生徒。「今週は休み」・管理者が今週休みにした・未提出の生徒は対象外（excluded に入れる）
 * - 教科: 自動調整の対象の教科で、担当講師がいて、希望回数を出したもの
 * - すでにある授業: 取消以外で、「仮」のリフレクション（自動調整で作り直すもの）を除いたもの
 * - 特別授業（取消以外）の講師・生徒は、その時間に重なる枠を使わない（Q47 案B。欠席の連絡をした生徒はふさがない）
 */
export async function buildSchedulerInput(db: Db, weekStart: string) {
  const ctx = await weekContext(db, weekStart);
  const weekId = ctx.week?.id;
  const slots = ctx.slots.map((s, i, all) => ({
    id: s.startAt,
    dateKey: s.dateKey,
    order: all.slice(0, i).filter((p) => p.dateKey === s.dateKey).length,
  }));
  const base: SchedulerInput = {
    slots,
    teachers: [],
    students: [],
    maxParallel: ctx.settings.maxParallelLessons,
    maxWeeklyPerSubject: ctx.settings.maxWeeklyPerSubject,
    existing: [],
  };
  const studentsAll = await db.user.findMany({ where: { role: "STUDENT" }, select: { id: true }, orderBy: { loginCode: "asc" } });
  if (!weekId) {
    return {
      input: base,
      excluded: studentsAll.map((s) => ({ studentId: s.id, reason: "NOT_SUBMITTED" as ExcludedReason })),
    };
  }

  const offIds = new Set((await db.weekOff.findMany({ where: { weekId } })).map((o) => o.userId));

  // 特別授業でふさがっている枠（人ごと）
  const slotMs = ctx.settings.slotMinutes * MINUTE_MS;
  const specialBlocked = new Set<string>();
  for (const sp of await specialBusyOfWeek(db, weekStart)) {
    for (const s of ctx.slots) {
      if (!overlaps(s.startAt, Date.parse(s.startAt) + slotMs, sp.startAt, sp.endAt)) continue;
      for (const userId of [sp.teacherId, ...sp.studentIds]) specialBlocked.add(`${userId}|${s.startAt}`);
    }
  }
  const free = (userId: string, slotId: string) => !specialBlocked.has(`${userId}|${slotId}`);

  const teacherSubs = await db.teacherSubmission.findMany({
    where: { weekId, submittedAt: { not: null } },
    include: { slots: { include: { students: true } } },
    orderBy: { teacher: { loginCode: "asc" } },
  });
  const teachers: SchedulerTeacher[] = teacherSubs
    .filter((t) => !offIds.has(t.teacherId))
    .map((t) => ({
      id: t.teacherId,
      slots: t.slots.filter((s) => free(t.teacherId, s.startAt.toISOString())).map((s) => ({
        slotId: s.startAt.toISOString(),
        preferred: s.preference === "PREFERRED",
        studentFilter: s.studentFilter,
        studentIds: s.students.map((x) => x.studentId),
      })),
    }));

  const assignments = await db.assignment.findMany({ where: { subject: { autoSchedule: true } } });
  const studentSubs = await db.studentSubmission.findMany({
    where: { weekId, submittedAt: { not: null } },
    include: { slots: true, requests: true },
  });
  const subByStudent = new Map(studentSubs.map((s) => [s.studentId, s]));

  const students: SchedulerStudent[] = [];
  const excluded: { studentId: string; reason: ExcludedReason }[] = [];
  for (const { id } of studentsAll) {
    const sub = subByStudent.get(id);
    if (offIds.has(id)) excluded.push({ studentId: id, reason: "OFF_BY_ADMIN" });
    else if (!sub) excluded.push({ studentId: id, reason: "NOT_SUBMITTED" });
    else if (sub.isOff) excluded.push({ studentId: id, reason: "OFF" });
    else {
      const mine = assignments.filter((a) => a.studentId === id);
      students.push({
        id,
        availableSlotIds: sub.slots.map((s) => s.startAt.toISOString()).filter((slotId) => free(id, slotId)),
        requests: sub.requests
          .map((r) => ({
            subjectId: r.subjectId,
            count: r.count,
            teacherIds: mine.filter((a) => a.subjectId === r.subjectId).map((a) => a.teacherId),
          }))
          .filter((r) => r.teacherIds.length > 0),
      });
    }
  }

  const lessons = await db.lesson.findMany({
    where: {
      weekId,
      status: { not: "CANCELLED" },
      NOT: { kind: "REFLECTION", status: "TENTATIVE" },
    },
  });
  // 枠の時間にそろっていない授業（塾長が自由な時間帯で入れたもの）は、重なる枠をすべてふさぐ
  const existing: ExistingLesson[] = lessons.map((l) => {
    const blockSlotIds = ctx.slots
      .filter((s) => overlaps(s.startAt, Date.parse(s.startAt) + slotMs, l.startAt, l.endAt))
      .map((s) => s.startAt);
    return {
      slotId: blockSlotIds[0] ?? l.startAt.toISOString(),
      teacherId: l.teacherId,
      studentId: l.studentId,
      subjectId: l.subjectId,
      blockSlotIds,
      dateKey: toJst(l.startAt).dateKey,
    };
  });

  return { input: { ...base, teachers, students, existing }, excluded };
}
