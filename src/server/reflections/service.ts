import { z } from "zod";
import type { Db } from "../db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { fullName } from "../submission/context.js";
import { AttendanceError, extensionEndAt, extensionMinutesOf } from "../attendance/service.js";
import type {
  ReflectionItem,
  ReflectionListView,
  StudentReflectionInput,
  TeacherReflectionInput,
} from "../../shared/reflection-types.js";

/** 1つの記入欄の長さの上限（文字） */
export const REFLECTION_MAX_LENGTH = 4000;
/** 一覧で一度に返す件数 */
const PAGE_SIZE = 30;

export class ReflectionError extends Error {}

const text = z.string().max(REFLECTION_MAX_LENGTH, `${REFLECTION_MAX_LENGTH}文字以内で書いてください`);
export const StudentReflectionSchema = z.object({ good: text, bad: text });
export const TeacherReflectionSchema = z.object({
  understanding: z.enum(["A", "B", "C"]).nullable(),
  comment: text,
  handover: text,
  report: text,
  /** 延長時間（分）。送らなければ変えない（Q34回答: 勤怠の延長は振り返りで入れる） */
  extensionMinutes: z.number().int("延長時間は整数（分）で入力してください").min(0, "延長時間は0以上で入力してください").max(24 * 60).optional(),
});

type Viewer = { id: string; role: "STUDENT" | "TEACHER" | "ADMIN" };

/** 振り返りを書ける授業か（確定していて、始まった後） */
const writable = (l: { status: string; startAt: Date }, now: Date) => l.status === "CONFIRMED" && l.startAt <= now;

export interface ReflectionQuery {
  studentId?: string;
  subjectId?: string;
  /** 講師: 自分の授業だけ */
  mine?: boolean;
  /** この日時より前の授業（続きを読むとき） */
  before?: Date;
}

/**
 * 振り返りの一覧（新しい授業から）。
 * - 生徒: 自分の授業（始まった確定の授業）
 * - 講師: 自分の授業と、ほかの講師の授業のうち振り返りが書かれたもの（講師全員が見られる）
 * - 塾長: すべての授業（始まった確定の授業）
 */
export async function listReflections(db: Db, viewer: Viewer, now: Date, q: ReflectionQuery): Promise<ReflectionListView> {
  const where: Prisma.LessonWhereInput = {
    status: "CONFIRMED",
    startAt: { lte: now, ...(q.before ? { lt: q.before } : {}) },
  };
  if (viewer.role === "STUDENT") {
    where.studentId = viewer.id;
  } else {
    if (q.studentId) where.studentId = q.studentId;
    if (viewer.role === "TEACHER") {
      where.OR = q.mine
        ? [{ teacherId: viewer.id }]
        : [{ teacherId: viewer.id }, { studentReflection: { isNot: null } }, { teacherReflection: { isNot: null } }];
    }
  }
  if (q.subjectId) where.subjectId = q.subjectId;

  const lessons = await db.lesson.findMany({
    where,
    include: {
      subject: true,
      student: true,
      teacher: true,
      studentReflection: true,
      teacherReflection: { include: { teacher: true } },
      attendance: true,
    },
    orderBy: { startAt: "desc" },
    take: PAGE_SIZE + 1,
  });
  const page = lessons.slice(0, PAGE_SIZE);
  const items = page.map((l) => toItem(l, viewer, now));

  let students: ReflectionListView["students"] = [];
  if (viewer.role !== "STUDENT") {
    const rows = await db.user.findMany({ where: { role: "STUDENT" }, orderBy: { loginCode: "asc" } });
    students = rows.map((u) => ({ id: u.id, name: `${u.loginCode} ${fullName(u)}` }));
  }
  const subjects = (await db.subject.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })).map((s) => ({
    id: s.id,
    name: s.name,
  }));
  return {
    items,
    nextBefore: lessons.length > PAGE_SIZE ? page[page.length - 1]!.startAt.toISOString() : null,
    students,
    subjects,
  };
}

type LessonWithReflections = Prisma.LessonGetPayload<{
  include: {
    subject: true;
    student: true;
    teacher: true;
    studentReflection: true;
    teacherReflection: { include: { teacher: true } };
    attendance: true;
  };
}>;

/** 役割に応じて、見られる項目だけにする */
function toItem(l: LessonWithReflections, viewer: Viewer, now: Date): ReflectionItem {
  const isStudent = viewer.role === "STUDENT";
  const sr = l.studentReflection;
  const tr = l.teacherReflection;
  let teacher: ReflectionItem["teacher"] = null;
  if (tr) {
    const canSeeReport = viewer.role === "ADMIN" || (viewer.role === "TEACHER" && tr.teacherId === viewer.id);
    teacher = {
      understanding: tr.understanding,
      comment: tr.comment,
      handover: isStudent ? null : tr.handover,
      report: canSeeReport ? tr.report : null,
      teacherName: isStudent ? "" : fullName(tr.teacher),
      updatedAt: tr.updatedAt.toISOString(),
    };
    // 生徒には、見られる項目（理解度・コメント）が空なら出さない
    if (isStudent && !tr.understanding && !tr.comment) teacher = null;
  }
  return {
    lessonId: l.id,
    startAt: l.startAt.toISOString(),
    endAt: l.endAt.toISOString(),
    subjectId: l.subjectId,
    subjectName: l.subject.name,
    studentId: l.studentId,
    studentName: isStudent ? "" : fullName(l.student),
    teacherName: isStudent ? "" : fullName(l.teacher),
    student: sr ? { good: sr.good, bad: sr.bad, updatedAt: sr.updatedAt.toISOString() } : null,
    teacher,
    // 延長時間は、その授業の講師と塾長だけ
    extension:
      viewer.role === "ADMIN" || (viewer.role === "TEACHER" && l.teacherId === viewer.id)
        ? { minutes: extensionMinutesOf(l.endAt, l.attendance?.actualEndAt ?? null), locked: l.attendance?.adminMinutes != null }
        : null,
    canWriteStudent: isStudent && l.studentId === viewer.id && writable(l, now),
    canWriteTeacher: viewer.role === "TEACHER" && l.teacherId === viewer.id && writable(l, now),
  };
}

/** 生徒の振り返りを保存する（自分の授業で、始まった後。何度でも直せる） */
export async function saveStudentReflection(db: Db, studentId: string, lessonId: string, input: StudentReflectionInput, now: Date) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId } });
  if (!lesson || lesson.studentId !== studentId) throw new ReflectionError("授業が見つかりません");
  if (!writable(lesson, now)) throw new ReflectionError("この授業の振り返りはまだ書けません（授業が始まった後に書けます）");
  const data = { good: input.good.trim(), bad: input.bad.trim() };
  await db.studentReflection.upsert({
    where: { lessonId },
    update: data,
    create: { lessonId, studentId, ...data },
  });
}

/**
 * 講師の振り返りを保存する（自分が講師の授業で、始まった後。何度でも直せる）。
 * 延長時間（extensionMinutes）を送ったら、勤怠の実際の終了時刻もいっしょに保存する
 */
export async function saveTeacherReflection(db: Db, teacherId: string, lessonId: string, input: TeacherReflectionInput, now: Date) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, include: { attendance: true } });
  if (!lesson || lesson.teacherId !== teacherId) throw new ReflectionError("授業が見つかりません");
  if (!writable(lesson, now)) throw new ReflectionError("この授業の振り返りはまだ書けません（授業が始まった後に書けます）");
  const data = {
    teacherId,
    understanding: input.understanding,
    comment: input.comment.trim(),
    handover: input.handover.trim(),
    report: input.report.trim(),
  };
  const reflection = db.teacherReflection.upsert({ where: { lessonId }, update: data, create: { lessonId, ...data } });
  if (input.extensionMinutes === undefined) {
    await reflection;
    return;
  }
  let actualEndAt: Date | null;
  try {
    actualEndAt = extensionEndAt(lesson, lesson.attendance, input.extensionMinutes, now);
  } catch (e) {
    if (e instanceof AttendanceError) throw new ReflectionError(e.message);
    throw e;
  }
  const changed = (lesson.attendance?.actualEndAt?.getTime() ?? null) !== (actualEndAt?.getTime() ?? null);
  await db.$transaction([
    reflection,
    ...(changed
      ? [
          db.lessonAttendance.upsert({
            where: { lessonId },
            update: { actualEndAt, teacherEnteredAt: now },
            create: { lessonId, actualEndAt, teacherEnteredAt: now },
          }),
        ]
      : []),
  ]);
}

/**
 * 次の授業の前に見せる、前回の振り返り。
 * 前回 = 同じ生徒・同じ教科の、この授業より前の確定した授業のうち一番新しいもの（Q29回答）
 * - 講師には「次回引き継ぎ」、生徒には「できなかったところ」
 * - 前回が未記入なら、未記入であることを出す（text が空文字）
 */
export async function previousNote(
  db: Db,
  lesson: { studentId: string; subjectId: string; startAt: Date },
  role: "STUDENT" | "TEACHER",
): Promise<{ lessonStartAt: string; text: string } | null> {
  const prev = await db.lesson.findFirst({
    where: {
      studentId: lesson.studentId,
      subjectId: lesson.subjectId,
      status: "CONFIRMED",
      startAt: { lt: lesson.startAt },
    },
    orderBy: { startAt: "desc" },
    include: { studentReflection: true, teacherReflection: true },
  });
  if (!prev) return null;
  const text = role === "TEACHER" ? prev.teacherReflection?.handover : prev.studentReflection?.bad;
  // 前回が未記入でも、未記入であることを出す（Q29回答）。さらに前の記入はさかのぼらない
  return { lessonStartAt: prev.startAt.toISOString(), text: text ?? "" };
}
