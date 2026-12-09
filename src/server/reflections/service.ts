/**
 * 振り返り（リリース3）: 生徒と講師の振り返りの一覧・保存、次の授業の前に見せる前回の振り返り。
 * 役割ごとに見られる項目を出し分ける。仕様は docs/spec/10-reflections-and-questions.md
 */
import { z } from "zod";
import type { Db } from "../db.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { codeAndName, fullName } from "../../shared/names.js";
import { AttendanceError, extensionEndAt, extensionMinutesOf } from "../attendance/service.js";
import { prevStudentLeftAt, roomTimes, type LessonForPrev } from "../attendance/room-times.js";
import { lessonsBefore, prevStudentLeftFor } from "../attendance/prev-lesson.js";
import type {
  ReflectionItem,
  ReflectionListView,
  StudentReflectionInput,
  TeacherReflectionInput,
} from "../../shared/reflection-types.js";
import { AppError } from "../errors.js";
import { SUBJECT_ORDER } from "../admin/subjects.js";

/** 1つの記入欄の長さの上限（文字） */
export const REFLECTION_MAX_LENGTH = 4000;
/** 一覧で一度に返す件数 */
const PAGE_SIZE = 30;

/** 振り返りを保存できないとき（409） */
export class ReflectionError extends AppError {
  constructor(message: string) {
    super(message, 409, "REFLECTION");
  }
}

const text = z.string().max(REFLECTION_MAX_LENGTH, `${REFLECTION_MAX_LENGTH}文字以内で書いてください`);
export const StudentReflectionSchema = z.object({ good: text, bad: text });
export const TeacherReflectionSchema = z.object({
  understanding: z.enum(["A", "B", "C"]).nullable(),
  comment: text,
  handover: text,
  report: text,
  /** 延長時間（分）。送らなければ変えない（勤怠の延長は振り返りで入れる） */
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
 * - 管理者: すべての授業（始まった確定の授業）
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

  const include = {
    subject: true,
    student: true,
    teacher: true,
    studentReflection: true,
    teacherReflection: { include: { teacher: true } },
    attendance: true,
    roomVisits: { select: { role: true, enteredAt: true, leftAt: true } },
  } as const;
  const orderBy = [{ startAt: "desc" }, { id: "asc" }] as const satisfies Prisma.LessonOrderByWithRelationInput[];
  const lessons = await db.lesson.findMany({ where, include, orderBy: [...orderBy], take: PAGE_SIZE + 1 });
  let page = lessons.slice(0, PAGE_SIZE);
  let hasMore = lessons.length > PAGE_SIZE;
  // 続きは「最後の授業の開始より前」から読むので、同じ時刻に始まる授業（部屋が2つ以上）が
  // ページの境目で分かれると、残りが抜けてしまう。境目の時刻の授業は、このページにすべて入れる
  if (hasMore && lessons[PAGE_SIZE]!.startAt.getTime() === page[page.length - 1]!.startAt.getTime()) {
    const boundary = page[page.length - 1]!.startAt;
    const sameTime = await db.lesson.findMany({ where: { AND: [where, { startAt: boundary }] }, include, orderBy: [...orderBy] });
    page = [...page.filter((l) => l.startAt.getTime() !== boundary.getTime()), ...sameTime];
    hasMore = (await db.lesson.count({ where: { AND: [where, { startAt: { lt: boundary } }] } })) > 0;
  }
  // 前の授業が延びたかを見る（実際の開始の決め方。room-times.ts）
  const prevs = page.length
    ? await lessonsBefore(db, [...new Set(page.map((l) => l.teacherId))], page[page.length - 1]!.startAt, page[0]!.startAt)
    : [];
  const items = page.map((l) => toItem(l, viewer, now, prevs));

  let students: ReflectionListView["students"] = [];
  if (viewer.role !== "STUDENT") {
    const rows = await db.user.findMany({ where: { role: "STUDENT" }, orderBy: { loginCode: "asc" } });
    students = rows.map((u) => ({ id: u.id, name: codeAndName(u) }));
  }
  const subjects = (await db.subject.findMany({ orderBy: SUBJECT_ORDER })).map((s) => ({
    id: s.id,
    name: s.name,
  }));
  return {
    items,
    nextBefore: hasMore ? page[page.length - 1]!.startAt.toISOString() : null,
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
    roomVisits: { select: { role: true; enteredAt: true; leftAt: true } };
  };
}>;

/** 延長時間の欄: ルームを使った授業は入退室から自動（講師は確認だけ）。使わなかった授業は講師が入れる */
function extensionView(l: LessonWithReflections, now: Date, prevs: LessonForPrev[]): NonNullable<ReflectionItem["extension"]> {
  const adminLocked = l.attendance?.adminMinutes != null;
  const room = roomTimes(l, l.roomVisits, now, prevStudentLeftAt(l, prevs, now));
  if (room) return { minutes: room.extensionMinutes, locked: true, source: "ROOM", delayMinutes: room.delayMinutes, adminLocked };
  return { minutes: extensionMinutesOf(l.endAt, l.attendance?.actualEndAt ?? null), locked: adminLocked, source: l.attendance?.actualEndAt ? "TEACHER" : null, delayMinutes: 0, adminLocked };
}

/** 役割に応じて、見られる項目だけにする */
function toItem(l: LessonWithReflections, viewer: Viewer, now: Date, prevs: LessonForPrev[]): ReflectionItem {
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
    // 延長時間は、その授業の講師と管理者だけ
    extension:
      viewer.role === "ADMIN" || (viewer.role === "TEACHER" && l.teacherId === viewer.id)
        ? extensionView(l, now, prevs)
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
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, include: { attendance: true, roomVisits: true } });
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
  // ルームを使った授業は、延長を入退室から自動で決める（講師の入力は使わない）
  if (input.extensionMinutes === undefined || roomTimes(lesson, lesson.roomVisits, now, await prevStudentLeftFor(db, lesson, now))) {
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
 * 前回 = 同じ生徒・同じ教科の、この授業より前の確定した授業のうち一番新しいもの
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
  // 前回が未記入でも、未記入であることを出す。さらに前の記入はさかのぼらない
  return { lessonStartAt: prev.startAt.toISOString(), text: text ?? "" };
}
