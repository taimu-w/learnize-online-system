import type { Db } from "../db.js";
import { getSettings } from "../admin/settings.js";
import { findWeek } from "../admin/weeks.js";
import { fullName } from "../../shared/names.js";
import { enqueue, type OutboxItem } from "../notify/outbox.js";
import * as M from "../notify/messages.js";
import { weekLabel } from "../notify/email-notifier.js";
import { addDays, HOUR_MS, jstDateTime, jstDayStart, MINUTE_MS, mondayOf, toJst, weekPoint } from "../../shared/time.js";

/** 未提出の生徒への連絡は、その時刻から何時間のあいだなら送るか（サーバーが止まっていたとき用） */
const NOTICE_WINDOW_MS = 12 * HOUR_MS;

/**
 * 定時の通知を「送る予定」に入れる（1分ごとに呼ぶ）。同じ通知は dedupeKey で二度入らない。
 * - 講師の催促: 催促の時刻〜講師の締め切りのあいだ、未提出の講師へ
 * - 生徒の催促: 催促の時刻〜生徒の締め切りのあいだ、未提出の生徒へ（「今週は休み」の提出は提出済み）
 * - 未提出の生徒への連絡: その時刻から12時間のあいだ
 * - いずれも塾長が「今週休み」にした人には送らない
 * - 当日の朝: その時刻を過ぎたら、今日これから始まる確定の授業がある生徒・講師へ1通
 * - 授業の前: 開始の◯分前〜開始のあいだ、生徒・講師へ
 * 催促と未提出の連絡は、LINE と連携している人には LINE で送る。授業のリマインドはメールだけ（仕様書「通知」）
 */
export async function enqueueReminders(db: Db, now: Date, appUrl?: string): Promise<number> {
  const s = await getSettings(db);
  const today = toJst(now).dateKey;
  const items: OutboxItem[] = [];
  const t = now.getTime();
  const within = (from: Date, to: Date) => from.getTime() <= t && t < to.getTime();

  const teachers = await db.user.findMany({ where: { role: "TEACHER" } });
  const students = await db.user.findMany({ where: { role: "STUDENT" } });

  for (const weekStart of [mondayOf(today), addDays(mondayOf(today), 7)]) {
    const tr = weekPoint(weekStart, s.teacherReminderDayOffset, s.teacherReminderTime);
    const td = weekPoint(weekStart, s.teacherDeadlineDayOffset, s.teacherDeadlineTime);
    const sr = weekPoint(weekStart, s.studentReminderDayOffset, s.studentReminderTime);
    const sd = weekPoint(weekStart, s.studentDeadlineDayOffset, s.studentDeadlineTime);
    const ns = weekPoint(weekStart, s.noSubmissionNoticeDayOffset, s.noSubmissionNoticeTime);
    const doTeacher = within(tr, td);
    const doStudent = within(sr, sd);
    const doNotice = within(ns, new Date(ns.getTime() + NOTICE_WINDOW_MS));
    if (!doTeacher && !doStudent && !doNotice) continue;

    const week = await findWeek(db, weekStart);
    const offIds = new Set(week ? (await db.weekOff.findMany({ where: { weekId: week.id } })).map((o) => o.userId) : []);
    const label = weekLabel(new Date(`${weekStart}T00:00:00+09:00`));
    const submittedTeachers = new Set(
      week ? (await db.teacherSubmission.findMany({ where: { weekId: week.id, submittedAt: { not: null } } })).map((x) => x.teacherId) : [],
    );
    const submittedStudents = new Set(
      week ? (await db.studentSubmission.findMany({ where: { weekId: week.id, submittedAt: { not: null } } })).map((x) => x.studentId) : [],
    );

    if (doTeacher)
      for (const u of teachers.filter((u) => !offIds.has(u.id) && !submittedTeachers.has(u.id)))
        items.push({ kind: "TEACHER_REMINDER", preferLine: true, dedupeKey: `teacher-reminder:${weekStart}:${u.id}`, userId: u.id, to: u.email ?? "", ...M.teacherReminder(fullName(u), label, td, appUrl) });
    const notSubmitted = students.filter((u) => !offIds.has(u.id) && !submittedStudents.has(u.id));
    if (doStudent)
      for (const u of notSubmitted)
        items.push({ kind: "STUDENT_REMINDER", preferLine: true, dedupeKey: `student-reminder:${weekStart}:${u.id}`, userId: u.id, to: u.email ?? "", ...M.studentReminder(fullName(u), label, sd, appUrl) });
    if (doNotice)
      for (const u of notSubmitted)
        items.push({ kind: "NO_SUBMISSION_NOTICE", preferLine: true, dedupeKey: `no-submission:${weekStart}:${u.id}`, userId: u.id, to: u.email ?? "", ...M.noSubmissionNotice(fullName(u), label, appUrl) });
  }

  // 授業のリマインド
  const include = { student: true, teacher: true, subject: true } as const;
  type L = Awaited<ReturnType<typeof db.lesson.findMany<{ include: typeof include }>>>[number];
  const info = (l: L): M.LessonInfo => ({ startAt: l.startAt, endAt: l.endAt, subjectName: l.subject.name, studentName: fullName(l.student), teacherName: fullName(l.teacher) });

  if (now >= jstDateTime(today, s.morningReminderTime)) {
    const lessons = await db.lesson.findMany({
      where: { status: "CONFIRMED", startAt: { gt: now, lt: jstDayStart(addDays(today, 1)) } },
      include,
      orderBy: { startAt: "asc" },
    });
    const people = new Map<string, { role: "STUDENT" | "TEACHER"; user: L["student"]; lessons: M.LessonInfo[] }>();
    for (const l of lessons)
      for (const [role, user] of [["STUDENT", l.student], ["TEACHER", l.teacher]] as const) {
        if (!people.has(user.id)) people.set(user.id, { role, user, lessons: [] });
        people.get(user.id)!.lessons.push(info(l));
      }
    for (const { role, user, lessons: ls } of people.values())
      items.push({ kind: "MORNING_REMINDER", dedupeKey: `morning:${today}:${user.id}`, userId: user.id, to: user.email ?? "", ...M.morningReminder(role, fullName(user), ls, appUrl) });
  }

  const soon = await db.lesson.findMany({
    where: { status: "CONFIRMED", startAt: { gt: now, lte: new Date(t + s.lessonReminderMinutesBefore * MINUTE_MS) } },
    include,
  });
  for (const l of soon)
    for (const [role, user] of [["STUDENT", l.student], ["TEACHER", l.teacher]] as const)
      items.push({
        kind: "BEFORE_LESSON",
        dedupeKey: `before:${l.id}:${l.startAt.toISOString()}:${user.id}`,
        userId: user.id,
        to: user.email ?? "",
        ...M.beforeLessonReminder(role, fullName(user), info(l), s.lessonReminderMinutesBefore, appUrl),
      });

  return enqueue(db, items, now);
}
