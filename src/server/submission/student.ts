/**
 * 生徒の予定の提出（行ける時間と、希望の回数。「今週は休み」も提出として扱う）。仕様は docs/spec/04-submission.md
 */
import type { Db } from "../db.js";
import { findWeek, getOrCreateWeek } from "../admin/weeks.js";
import { addDays } from "../../shared/time.js";
import type { StudentSubmissionInput, StudentSubmissionView } from "../../shared/submission-types.js";
import { isOffByAdmin, shiftToThisWeek, weekContext, type WeekContext } from "./context.js";
import { visibleSlotsForStudent } from "./visibility.js";
import { SubmissionError } from "./teacher.js";

/** 希望回数の初期値 */
export const DEFAULT_REQUEST_COUNT = 1;

function editState(ctx: WeekContext, now: Date, off: boolean) {
  if (off) return { canEdit: false, lockedReason: "管理者がこの週を「今週休み」に設定しています。予定の提出は必要ありません。" };
  if (now < ctx.studentOpen) return { canEdit: false, lockedReason: "まだ提出の期間ではありません。" };
  if (now >= ctx.studentDeadline) {
    return { canEdit: false, lockedReason: "締め切りを過ぎたため、予定は変更できません。変更が必要なら管理者に連絡してください。" };
  }
  return { canEdit: true, lockedReason: null };
}

/** 希望回数を入力する教科: 自動調整の対象で、担当講師がいる教科 */
async function studentSubjects(db: Db, studentId: string) {
  const rows = await db.assignment.findMany({
    where: { studentId, subject: { autoSchedule: true } },
    include: { subject: true },
    orderBy: { subject: { sortOrder: "asc" } },
  });
  const map = new Map<string, { id: string; name: string }>();
  for (const r of rows) map.set(r.subjectId, { id: r.subjectId, name: r.subject.name });
  return [...map.values()];
}

/** 講師からのメッセージ: 対象の指定がない（担当生徒全員）か、この生徒が対象のもの。講師名は出さない */
async function messagesFor(db: Db, weekId: string | undefined, studentId: string) {
  if (!weekId) return [];
  const teacherIds = (await db.assignment.findMany({ where: { studentId }, select: { teacherId: true } })).map((a) => a.teacherId);
  const msgs = await db.teacherMessage.findMany({
    where: { submission: { weekId, teacherId: { in: teacherIds }, submittedAt: { not: null } } },
    include: { targets: true },
  });
  return msgs.filter((m) => m.targets.length === 0 || m.targets.some((t) => t.studentId === studentId)).map((m) => m.body);
}

export async function getStudentSubmission(db: Db, studentId: string, weekStart: string, now: Date): Promise<StudentSubmissionView> {
  const ctx = await weekContext(db, weekStart);
  const off = await isOffByAdmin(db, ctx.week?.id, studentId);
  const visible = await visibleSlotsForStudent(db, ctx.week?.id, studentId);
  const available = ctx.slots.map((s) => s.startAt).filter((k) => visible.has(k));
  const sub = ctx.week
    ? await db.studentSubmission.findUnique({
        where: { weekId_studentId: { weekId: ctx.week.id, studentId } },
        include: { slots: true, requests: true },
      })
    : null;
  const subjects = await studentSubjects(db, studentId);

  const prevWeek = await findWeek(db, addDays(weekStart, -7));
  const prev = prevWeek
    ? await db.studentSubmission.findUnique({
        where: { weekId_studentId: { weekId: prevWeek.id, studentId } },
        include: { slots: true },
      })
    : null;
  const previousSlots = (prev?.slots ?? [])
    .map((s) => shiftToThisWeek(s.startAt, weekStart, ctx.settings))
    .filter((k): k is string => k !== null && visible.has(k));

  // 希望回数の初期値は1回（まだ入力していない教科）。保存した後で上限が下がったら、上限に合わせる（そのままだと出し直せない）
  const requests: Record<string, number> = {};
  for (const s of subjects) {
    const saved = sub?.requests.find((r) => r.subjectId === s.id)?.count ?? DEFAULT_REQUEST_COUNT;
    requests[s.id] = Math.min(saved, ctx.settings.maxWeeklyPerSubject);
  }

  return {
    weekStart,
    openAt: ctx.studentOpen.toISOString(),
    deadline: ctx.studentDeadline.toISOString(),
    submittedAt: sub?.submittedAt?.toISOString() ?? null,
    ...editState(ctx, now, off),
    isOffByAdmin: off,
    maxWeeklyPerSubject: ctx.settings.maxWeeklyPerSubject,
    allSlots: ctx.slots,
    availableSlots: available,
    subjects,
    messages: await messagesFor(db, ctx.week?.id, studentId),
    current: {
      isOff: sub?.isOff ?? false,
      messageToAdmin: sub?.messageToAdmin ?? "",
      // 提出した後で選べなくなった枠（講師が今週休みになった・担当が変わったなど）は出さない。
      // 出すと画面では外せず、出し直しが「選べない枠」で断られてしまう
      slots: (sub?.slots ?? []).map((s) => s.startAt.toISOString()).filter((k) => ctx.slotSet.has(k) && visible.has(k)),
      requests,
    },
    previousSlots,
  };
}

export async function saveStudentSubmission(db: Db, studentId: string, input: StudentSubmissionInput, now: Date) {
  const ctx = await weekContext(db, input.weekStart);
  const week = ctx.week ?? (await getOrCreateWeek(db, input.weekStart));
  const state = editState(ctx, now, await isOffByAdmin(db, week.id, studentId));
  if (!state.canEdit) throw new SubmissionError(state.lockedReason!);

  const subjects = await studentSubjects(db, studentId);
  const subjectIds = new Set(subjects.map((s) => s.id));
  for (const [id, count] of Object.entries(input.requests)) {
    if (!subjectIds.has(id)) throw new SubmissionError("受講していない教科が含まれています");
    if (!Number.isInteger(count) || count < 0 || count > ctx.settings.maxWeeklyPerSubject) {
      throw new SubmissionError(`希望回数は0〜${ctx.settings.maxWeeklyPerSubject}回で入力してください`);
    }
  }
  const visible = await visibleSlotsForStudent(db, week.id, studentId);
  const slots = input.isOff ? [] : [...new Set(input.slots)];
  if (slots.some((k) => !visible.has(k))) {
    throw new SubmissionError("選べない枠が含まれています。画面を開き直してください。");
  }

  await db.$transaction(async (tx) => {
    const sub = await tx.studentSubmission.upsert({
      where: { weekId_studentId: { weekId: week.id, studentId } },
      create: { weekId: week.id, studentId, isOff: input.isOff, messageToAdmin: input.messageToAdmin, submittedAt: now },
      update: { isOff: input.isOff, messageToAdmin: input.messageToAdmin, submittedAt: now },
    });
    await tx.studentSlot.deleteMany({ where: { submissionId: sub.id } });
    await tx.studentSubjectRequest.deleteMany({ where: { submissionId: sub.id } });
    if (slots.length) {
      await tx.studentSlot.createMany({ data: slots.map((k) => ({ submissionId: sub.id, startAt: new Date(k) })) });
    }
    await tx.studentSubjectRequest.createMany({
      data: subjects.map((s) => ({ submissionId: sub.id, subjectId: s.id, count: input.requests[s.id] ?? DEFAULT_REQUEST_COUNT })),
    });
  });
}
