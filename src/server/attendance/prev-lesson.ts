/**
 * 同じ講師の前の授業（リフレクション・特別授業）を DB から読み、延びていたら前の生徒の退室時刻を返す。
 * 実際の開始の決め方は room-times.ts
 */
import type { Db } from "../db.js";
import { prevStudentLeftAt, type LessonForPrev } from "./room-times.js";
import { DAY_MS } from "../../shared/time.js";


/** startAt の前日から startAt までに終わる、同じ講師の授業（入退室つき） */
export async function lessonsBefore(db: Db, teacherIds: string[], from: Date, to: Date): Promise<LessonForPrev[]> {
  const where = { teacherId: { in: teacherIds }, endAt: { gte: new Date(from.getTime() - DAY_MS), lte: to } };
  const [lessons, specials] = await Promise.all([
    db.lesson.findMany({ where: { ...where, status: "CONFIRMED" }, include: { roomVisits: { select: { role: true, enteredAt: true, leftAt: true } } } }),
    db.specialLesson.findMany({ where: { ...where, cancelledAt: null }, include: { visits: { select: { role: true, enteredAt: true, leftAt: true } } } }),
  ]);
  return [
    ...lessons.map((l) => ({ id: l.id, teacherId: l.teacherId, startAt: l.startAt, endAt: l.endAt, visits: l.roomVisits })),
    ...specials.map((s) => ({ id: s.id, teacherId: s.teacherId, startAt: s.startAt, endAt: s.endAt, visits: s.visits })),
  ];
}

/** 1つの授業について、前の授業が延びたときの前の生徒の退室時刻（延びていなければ null） */
export async function prevStudentLeftFor(db: Db, lesson: { id: string; teacherId: string; startAt: Date }, now: Date): Promise<Date | null> {
  return prevStudentLeftAt(lesson, await lessonsBefore(db, [lesson.teacherId], lesson.startAt, lesson.startAt), now);
}
