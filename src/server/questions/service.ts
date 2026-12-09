/**
 * 質問機能（リリース3）: 生徒の質問 → 管理者が講師に割り当て → 講師の回答 → 管理者の承認・差し戻し → 生徒へ。
 * 仕様は docs/spec/10-reflections-and-questions.md
 */
import { z } from "zod";
import type { Db } from "../db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { codeAndName, fullName } from "../../shared/names.js";
import { getSettings } from "../admin/settings.js";
import { DAY_MS, jstMonthStart, shiftMonth } from "../../shared/time.js";
import { checkOwnUnlinked, MAX_FILES_PER_POST, toDto } from "../attachments/service.js";
import {
  studentStatusOf,
  type AnswerCountsView,
  type QuestionStatusCode,
  type StaffQuestion,
  type StudentQuestion,
} from "../../shared/question-types.js";
import { AppError } from "../errors.js";

/** 質問・回答の長さの上限（文字） */
export const QUESTION_MAX_LENGTH = 10000;

/** 質問の操作ができないとき（409） */
export class QuestionError extends AppError {
  constructor(message: string) {
    super(message, 409, "QUESTION");
  }
}

const body = z
  .string()
  .trim()
  .min(1, "内容を書いてください")
  .max(QUESTION_MAX_LENGTH, `${QUESTION_MAX_LENGTH}文字以内で書いてください`);
export const BodySchema = z.object({ body, attachmentIds: z.array(z.string()).max(MAX_FILES_PER_POST).default([]) });
export const ReturnSchema = z.object({ comment: body });
export const AssignSchema = z.object({ teacherId: z.string().min(1) });

const byCreated = { orderBy: { createdAt: "asc" } } as const;
const include = {
  student: { include: { student: true } },
  teacher: true,
  attachments: byCreated,
  answers: { include: { teacher: true, attachments: byCreated }, orderBy: { submittedAt: "asc" } },
} as const;
type QuestionFull = Prisma.QuestionGetPayload<{ include: typeof include }>;

// ───────── 生徒 ─────────

export async function createQuestion(db: Db, studentId: string, text: string, now: Date, attachmentIds: string[] = []) {
  const ids = await checkOwnUnlinked(db, studentId, attachmentIds);
  return db.$transaction(async (tx) => {
    const q = await tx.question.create({ data: { studentId, body: text, createdAt: now } });
    if (ids.length) await tx.attachment.updateMany({ where: { id: { in: ids } }, data: { questionId: q.id } });
    return q;
  });
}

/** 生徒の自分の質問（新しい順）。回答した講師は分からないようにする */
export async function studentQuestions(db: Db, studentId: string): Promise<StudentQuestion[]> {
  const rows = await db.question.findMany({
    where: { studentId },
    include: {
      attachments: byCreated,
      answers: { where: { review: "APPROVED" }, orderBy: { reviewedAt: "desc" }, take: 1, include: { attachments: byCreated } },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((q) => ({
    id: q.id,
    body: q.body,
    createdAt: q.createdAt.toISOString(),
    status: studentStatusOf(q.status),
    answer: q.status === "ANSWERED" ? (q.answers[0]?.body ?? null) : null,
    answeredAt: q.status === "ANSWERED" ? (q.answeredAt?.toISOString() ?? null) : null,
    attachments: q.attachments.map(toDto),
    answerAttachments: q.status === "ANSWERED" ? (q.answers[0]?.attachments ?? []).map(toDto) : [],
  }));
}

// ───────── 講師・管理者 ─────────

function toStaff(q: QuestionFull, dueDays: number, now: Date): StaffQuestion {
  const dueAt = new Date(q.createdAt.getTime() + dueDays * DAY_MS);
  return {
    id: q.id,
    body: q.body,
    createdAt: q.createdAt.toISOString(),
    status: q.status as QuestionStatusCode,
    studentId: q.studentId,
    studentName: fullName(q.student),
    studentGrade: q.student.student?.grade ?? "",
    teacherId: q.teacherId,
    teacherName: q.teacher ? fullName(q.teacher) : "",
    assignedAt: q.assignedAt?.toISOString() ?? null,
    answeredAt: q.answeredAt?.toISOString() ?? null,
    dueAt: dueAt.toISOString(),
    overdue: q.status !== "ANSWERED" && now > dueAt,
    attachments: q.attachments.map(toDto),
    answers: q.answers.map((a) => ({
      id: a.id,
      teacherName: fullName(a.teacher),
      body: a.body,
      submittedAt: a.submittedAt.toISOString(),
      review: a.review,
      reviewComment: a.reviewComment,
      reviewedAt: a.reviewedAt?.toISOString() ?? null,
      attachments: a.attachments.map(toDto),
    })),
  };
}

/** 管理者: すべての質問（承認前を先に、古い順。承認済みはその後に新しい順） */
export async function adminQuestions(db: Db, now: Date) {
  const { questionDueDays } = await getSettings(db);
  const [open, done, teachers] = await Promise.all([
    db.question.findMany({ where: { status: { not: "ANSWERED" } }, include, orderBy: { createdAt: "asc" } }),
    db.question.findMany({ where: { status: "ANSWERED" }, include, orderBy: { answeredAt: "desc" }, take: 200 }),
    db.user.findMany({ where: { role: "TEACHER" }, orderBy: { loginCode: "asc" } }),
  ]);
  return {
    questions: [...open, ...done].map((q) => toStaff(q, questionDueDays, now)),
    teachers: teachers.map((t) => ({ id: t.id, name: codeAndName(t) })),
    dueDays: questionDueDays,
  };
}

/** 講師: 自分に割り当てられた質問（回答待ち・差し戻しを先に） */
export async function teacherQuestions(db: Db, teacherId: string, now: Date): Promise<StaffQuestion[]> {
  const { questionDueDays } = await getSettings(db);
  const rows = await db.question.findMany({ where: { teacherId }, include, orderBy: { createdAt: "desc" } });
  const order: Record<QuestionStatusCode, number> = { RETURNED: 0, ASSIGNED: 1, REVIEW: 2, ANSWERED: 3, SUBMITTED: 4 };
  return rows
    .sort((a, b) => order[a.status] - order[b.status])
    .map((q) => {
      const s = toStaff(q, questionDueDays, now);
      // 講師には、ほかの講師の回答（割り当て直す前のもの）を見せない
      return { ...s, answers: s.answers.filter((_, i) => q.answers[i]!.teacherId === teacherId) };
    });
}

/** 管理者: 講師に割り当てる（承認前ならいつでも割り当て直せる）。同じ講師なら何もせず false */
export async function assignQuestion(db: Db, questionId: string, teacherId: string, now: Date) {
  const [q, t] = await Promise.all([
    db.question.findUnique({ where: { id: questionId } }),
    db.user.findUnique({ where: { id: teacherId } }),
  ]);
  if (!q) throw new QuestionError("質問が見つかりません");
  if (!t || t.role !== "TEACHER") throw new QuestionError("講師が見つかりません");
  if (q.status === "ANSWERED") throw new QuestionError("承認済みの質問は割り当て直せません");
  if (q.teacherId === teacherId) return false;
  await db.$transaction([
    // 確認待ちの回答があれば、割り当て直しで取り下げる（差し戻し扱い）
    db.questionAnswer.updateMany({
      where: { questionId, review: "PENDING" },
      data: { review: "RETURNED", reviewComment: "ほかの講師に割り当て直しました", reviewedAt: now },
    }),
    db.question.update({ where: { id: questionId }, data: { teacherId, assignedAt: now, status: "ASSIGNED" } }),
  ]);
  return true;
}

/** 講師: 回答を出す（回答待ち・差し戻しのとき）。管理者の確認待ちになる */
export async function submitAnswer(db: Db, teacherId: string, questionId: string, text: string, now: Date, attachmentIds: string[] = []) {
  const q = await db.question.findUnique({ where: { id: questionId } });
  if (!q || q.teacherId !== teacherId) throw new QuestionError("質問が見つかりません");
  if (q.status === "REVIEW") throw new QuestionError("管理者の確認待ちです。差し戻されたら書き直せます");
  if (q.status !== "ASSIGNED" && q.status !== "RETURNED") throw new QuestionError("この質問には回答できません");
  const ids = await checkOwnUnlinked(db, teacherId, attachmentIds);
  await db.$transaction(async (tx) => {
    const a = await tx.questionAnswer.create({ data: { questionId, teacherId, body: text, submittedAt: now } });
    if (ids.length) await tx.attachment.updateMany({ where: { id: { in: ids } }, data: { answerId: a.id } });
    await tx.question.update({ where: { id: questionId }, data: { status: "REVIEW" } });
  });
}

async function pendingAnswer(db: Db, questionId: string) {
  const q = await db.question.findUnique({ where: { id: questionId } });
  if (!q) throw new QuestionError("質問が見つかりません");
  if (q.status !== "REVIEW") throw new QuestionError("確認待ちの回答がありません");
  const a = await db.questionAnswer.findFirst({ where: { questionId, review: "PENDING" }, orderBy: { submittedAt: "desc" } });
  if (!a) throw new QuestionError("確認待ちの回答がありません");
  return { q, a };
}

/** 管理者: 回答を承認する → 生徒に届く */
export async function approveAnswer(db: Db, questionId: string, now: Date) {
  const { a } = await pendingAnswer(db, questionId);
  await db.$transaction([
    db.questionAnswer.update({ where: { id: a.id }, data: { review: "APPROVED", reviewedAt: now } }),
    db.question.update({ where: { id: questionId }, data: { status: "ANSWERED", answeredAt: now } }),
  ]);
}

/** 管理者: 直す点を書いて差し戻す → 講師が書き直す */
export async function returnAnswer(db: Db, questionId: string, comment: string, now: Date) {
  const { a } = await pendingAnswer(db, questionId);
  await db.$transaction([
    db.questionAnswer.update({ where: { id: a.id }, data: { review: "RETURNED", reviewComment: comment, reviewedAt: now } }),
    db.question.update({ where: { id: questionId }, data: { status: "RETURNED" } }),
  ]);
}

/** 管理者: 講師ごとの回答件数（その月に承認された回答の数。日本時間の月） */
export async function answerCounts(db: Db, month: string): Promise<AnswerCountsView> {
  const from = jstMonthStart(month);
  const to = jstMonthStart(shiftMonth(month, 1));
  const [teachers, grouped] = await Promise.all([
    db.user.findMany({ where: { role: "TEACHER" }, orderBy: { loginCode: "asc" } }),
    db.questionAnswer.groupBy({
      by: ["teacherId"],
      where: { review: "APPROVED", reviewedAt: { gte: from, lt: to } },
      _count: { _all: true },
    }),
  ]);
  const count = new Map(grouped.map((g) => [g.teacherId, g._count._all]));
  return {
    month,
    rows: teachers.map((t) => ({ teacherId: t.id, teacherName: codeAndName(t), count: count.get(t.id) ?? 0 })),
  };
}
