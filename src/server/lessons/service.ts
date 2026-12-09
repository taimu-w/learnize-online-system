/**
 * 生徒・講師の「自分の授業」と、生徒の欠席連絡（開始の1時間前まで）。仕様は docs/spec/06-confirm-and-changes.md
 */
import type { Db } from "../db.js";
import { fullName } from "../../shared/names.js";
import { addDays, HOUR_MS, jstDayStart, MINUTE_MS, toJst } from "../../shared/time.js";
import type { MyLesson } from "../../shared/lesson-types.js";
import { previousNote } from "../reflections/service.js";
import { roomStatesFor } from "../rooms/service.js";
import { AppError } from "../errors.js";

/** 欠席連絡の締め切り（開始の何分前か）。過ぎても連絡はできるが「直前の欠席」になる */
export const ABSENCE_DEADLINE_MINUTES = 60;
/** 自分の授業を何日先まで見せるか */
const DAYS_AHEAD = 28;

/** 授業の操作（欠席連絡など）ができないとき（409） */
export class LessonError extends AppError {
  constructor(message: string) {
    super(message, 409, "LESSON");
  }
}

const deadlineOf = (startAt: Date) => new Date(startAt.getTime() - ABSENCE_DEADLINE_MINUTES * MINUTE_MS);

/** 生徒・講師の自分の授業（今日から4週間）。「仮」は見せない */
export async function myLessons(db: Db, user: { id: string; role: string }, now: Date): Promise<MyLesson[]> {
  const today = toJst(now).dateKey;
  const from = jstDayStart(today);
  const to = jstDayStart(addDays(today, DAYS_AHEAD));
  const isStudent = user.role === "STUDENT";
  const lessons = await db.lesson.findMany({
    where: {
      ...(isStudent ? { studentId: user.id } : { teacherId: user.id }),
      status: { in: ["CONFIRMED", "ABSENT", "CANCELLED"] },
      startAt: { gte: from, lt: to },
    },
    include: { subject: true, student: true },
    orderBy: { startAt: "asc" },
  });
  // ルームの状態は、今から12時間以内に始まる・始まった確定の授業だけ
  const near = lessons.filter((l) => l.status === "CONFIRMED" && Math.abs(l.startAt.getTime() - now.getTime()) < 12 * HOUR_MS).map((l) => l.id);
  const rooms = await roomStatesFor(db, near, now);
  return Promise.all(lessons.map(async (l) => ({
    id: l.id,
    startAt: l.startAt.toISOString(),
    endAt: l.endAt.toISOString(),
    subjectName: l.subject.name,
    partnerName: isStudent ? "" : fullName(l.student),
    status: l.status as MyLesson["status"],
    absenceReportedAt: l.absenceReportedAt?.toISOString() ?? null,
    lateAbsence: !!l.absenceReportedAt && l.absenceReportedAt > deadlineOf(l.startAt),
    canReportAbsence: isStudent && l.status === "CONFIRMED" && now < l.startAt,
    absenceDeadline: deadlineOf(l.startAt).toISOString(),
    pastAbsenceDeadline: now > deadlineOf(l.startAt),
    previousNote:
      l.status === "CONFIRMED" && now < l.endAt ? await previousNote(db, l, isStudent ? "STUDENT" : "TEACHER") : null,
    room: rooms.get(l.id) ?? null,
  })));
}

/** 生徒の欠席連絡。開始前ならいつでもできる（1時間を切ったら「直前の欠席」として記録） */
export async function reportAbsence(db: Db, studentId: string, lessonId: string, now: Date) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId } });
  if (!lesson || lesson.studentId !== studentId) throw new LessonError("授業が見つかりません");
  if (lesson.status === "ABSENT") throw new LessonError("すでに欠席の連絡をしています");
  if (lesson.status !== "CONFIRMED") throw new LessonError("この授業は欠席の連絡ができません");
  if (now >= lesson.startAt) throw new LessonError("授業が始まった後は欠席の連絡ができません。管理者に連絡してください");
  const updated = await db.lesson.update({
    where: { id: lessonId },
    data: { status: "ABSENT", absenceReportedAt: now },
  });
  return { lesson: updated, late: now > deadlineOf(lesson.startAt) };
}
