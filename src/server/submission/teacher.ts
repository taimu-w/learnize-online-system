/**
 * 講師のシフトの提出（入れる時間）。仕様は docs/spec/04-submission.md
 */
import type { Db } from "../db.js";
import { findWeek, getOrCreateWeek } from "../admin/weeks.js";
import { addDays, defaultTargetWeek } from "../../shared/time.js";
import type {
  TeacherSubmissionInput,
  TeacherSubmissionView,
  TeacherSlotInput,
} from "../../shared/submission-types.js";
import { isOffByAdmin, shiftToThisWeek, weekContext } from "./context.js";
import { fullName } from "../../shared/names.js";
import { AppError } from "../errors.js";

/** 講師が選べる週の数（対象の週から） */
const WEEK_OPTIONS = 4;

/**
 * 講師が編集できるか。
 * - 管理者が「今週休み」にしている週は不可
 * - 一度も提出していなければ、締め切り後もいつでも提出できる
 * - 提出済みなら、締め切りまで編集できる
 */
function editState(now: Date, deadline: Date, submittedAt: Date | null, off: boolean) {
  if (off) return { canEdit: false, lockedReason: "管理者がこの週を「今週休み」に設定しています。変更が必要なら管理者に連絡してください。" };
  if (submittedAt && now >= deadline) {
    return { canEdit: false, lockedReason: "締め切りを過ぎたため、提出済みのシフトは変更できません。変更が必要なら管理者に連絡してください。" };
  }
  return { canEdit: true, lockedReason: null };
}

export function teacherWeekAllowed(weekStart: string, now: Date) {
  const first = defaultTargetWeek(now);
  return weekStart >= first && weekStart <= addDays(first, 7 * (WEEK_OPTIONS - 1));
}

async function assignedStudents(db: Db, teacherId: string) {
  const rows = await db.assignment.findMany({
    where: { teacherId },
    include: { student: true },
    orderBy: { student: { loginCode: "asc" } },
  });
  const map = new Map<string, { id: string; name: string }>();
  for (const r of rows) map.set(r.studentId, { id: r.studentId, name: fullName(r.student) });
  return [...map.values()];
}

export async function getTeacherSubmission(db: Db, teacherId: string, weekStart: string, now: Date): Promise<TeacherSubmissionView> {
  const ctx = await weekContext(db, weekStart);
  const sub = ctx.week
    ? await db.teacherSubmission.findUnique({
        where: { weekId_teacherId: { weekId: ctx.week.id, teacherId } },
        include: { slots: { include: { students: true } }, messages: { include: { targets: true } } },
      })
    : null;
  const off = await isOffByAdmin(db, ctx.week?.id, teacherId);

  // 前の週の提出（ワンタッチ用）
  const prevWeek = await findWeek(db, addDays(weekStart, -7));
  const prev = prevWeek
    ? await db.teacherSubmission.findUnique({
        where: { weekId_teacherId: { weekId: prevWeek.id, teacherId } },
        include: { slots: { include: { students: true } } },
      })
    : null;
  const students = await assignedStudents(db, teacherId);
  const studentIds = new Set(students.map((s) => s.id));
  const previousSlots: TeacherSlotInput[] = [];
  for (const s of prev?.slots ?? []) {
    const startAt = shiftToThisWeek(s.startAt, weekStart, ctx.settings);
    if (!startAt) continue;
    previousSlots.push({
      startAt,
      preference: s.preference,
      studentFilter: s.studentFilter,
      studentIds: s.students.map((x) => x.studentId).filter((id) => studentIds.has(id)),
    });
  }

  const first = defaultTargetWeek(now);
  return {
    weekStart,
    weekOptions: Array.from({ length: WEEK_OPTIONS }, (_, i) => addDays(first, 7 * i)),
    deadline: ctx.teacherDeadline.toISOString(),
    submittedAt: sub?.submittedAt?.toISOString() ?? null,
    ...editState(now, ctx.teacherDeadline, sub?.submittedAt ?? null, off),
    isOffByAdmin: off,
    slots: ctx.slots,
    students,
    current: {
      // 提出した後で担当から外れた生徒は、生徒指定とメッセージの宛先から外す（画面に出ない生徒が残ると、外せずに出し直せない）
      slots: (sub?.slots ?? [])
        .filter((s) => ctx.slotSet.has(s.startAt.toISOString()))
        .map((s) => {
          const ids = s.students.map((x) => x.studentId).filter((id) => studentIds.has(id));
          // 「この生徒以外」で指定した生徒が全員外れたら、「全員OK」と同じ
          const filter = s.studentFilter === "EXCEPT" && ids.length === 0 ? "ALL" : s.studentFilter;
          return { startAt: s.startAt.toISOString(), preference: s.preference, studentFilter: filter, studentIds: filter === "ALL" ? [] : ids };
        }),
      messages: (sub?.messages ?? []).flatMap((m) => {
        const ids = m.targets.map((t) => t.studentId).filter((id) => studentIds.has(id));
        // 宛先の生徒が全員外れたメッセージは出さない（宛先なし＝担当生徒全員になってしまうため）
        if (m.targets.length > 0 && ids.length === 0) return [];
        return [{ body: m.body, studentIds: ids }];
      }),
      messageToAdmin: sub?.messageToAdmin ?? "",
    },
    previousSlots,
  };
}

/** 提出を保存できないとき（締め切り後・選べない枠など。409） */
export class SubmissionError extends AppError {
  constructor(message: string) {
    super(message, 409, "CANNOT_EDIT");
  }
}

export async function saveTeacherSubmission(db: Db, teacherId: string, input: TeacherSubmissionInput, now: Date) {
  const ctx = await weekContext(db, input.weekStart);
  const week = ctx.week ?? (await getOrCreateWeek(db, input.weekStart));
  const existing = await db.teacherSubmission.findUnique({ where: { weekId_teacherId: { weekId: week.id, teacherId } } });
  const off = await isOffByAdmin(db, week.id, teacherId);
  const state = editState(now, ctx.teacherDeadline, existing?.submittedAt ?? null, off);
  if (!state.canEdit) throw new SubmissionError(state.lockedReason!);

  const students = new Set((await assignedStudents(db, teacherId)).map((s) => s.id));
  const seen = new Set<string>();
  for (const s of input.slots) {
    if (!ctx.slotSet.has(s.startAt)) throw new SubmissionError("授業の枠にない時間が含まれています。画面を開き直してください。");
    if (seen.has(s.startAt)) throw new SubmissionError("同じ枠が重なっています");
    seen.add(s.startAt);
    if (s.studentFilter !== "ALL" && s.studentIds.length === 0) {
      throw new SubmissionError("「この生徒のみ」「この生徒以外」の枠は、生徒を1人以上選んでください");
    }
    if (s.studentIds.some((id) => !students.has(id))) throw new SubmissionError("担当していない生徒は指定できません");
  }
  for (const m of input.messages) {
    if (m.studentIds.some((id) => !students.has(id))) throw new SubmissionError("担当していない生徒にはメッセージを送れません");
  }

  await db.$transaction(async (tx) => {
    const sub = await tx.teacherSubmission.upsert({
      where: { weekId_teacherId: { weekId: week.id, teacherId } },
      create: { weekId: week.id, teacherId, messageToAdmin: input.messageToAdmin, submittedAt: now },
      update: { messageToAdmin: input.messageToAdmin, submittedAt: now },
    });
    await tx.teacherSlot.deleteMany({ where: { submissionId: sub.id } });
    await tx.teacherMessage.deleteMany({ where: { submissionId: sub.id } });
    for (const s of input.slots) {
      await tx.teacherSlot.create({
        data: {
          submissionId: sub.id,
          startAt: new Date(s.startAt),
          preference: s.preference,
          studentFilter: s.studentFilter,
          students: { create: s.studentFilter === "ALL" ? [] : [...new Set(s.studentIds)].map((studentId) => ({ studentId })) },
        },
      });
    }
    for (const m of input.messages.filter((m) => m.body.trim())) {
      await tx.teacherMessage.create({
        data: {
          submissionId: sub.id,
          body: m.body.trim(),
          targets: { create: [...new Set(m.studentIds)].map((studentId) => ({ studentId })) },
        },
      });
    }
  });
}
