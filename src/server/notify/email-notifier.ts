import type { Db } from "../db.js";
import { fullName } from "../submission/context.js";
import { toJst } from "../../shared/time.js";
import { enqueue, type OutboxItem } from "./outbox.js";
import * as M from "./messages.js";
import type { LessonSnapshot, Notifier, NotifyEvent } from "./notifier.js";
import type { LessonInfo } from "./messages.js";

export const weekLabel = (weekStart: Date) => `${M.fmtDay(weekStart)}からの週`;

/**
 * 出来事からメールを作り、送る予定に入れる（送るのは deliverPending）。
 * - 週の確定 → その週に授業がある生徒・講師
 * - 確定後の追加・変更・取消 → 生徒・講師・塾長（Q10回答）。変更で担当が入れ替わったら前の人にも
 * - 欠席連絡 → 講師・塾長（Q20回答: LINE で知らせる。LINE 未連携ならメール）
 * - 質問機能 → 質問・回答の流れに沿って塾長・講師・生徒（Q30回答: メールだけ）
 * LINE と連携している人には、仕様書「通知」の表のとおり一部を LINE で送る（preferLine）:
 *   日程の確定、欠席連絡、当日の授業の追加・変更・取消。それ以外（日をまたぐ変更など）はメール
 */
export function emailNotifier(db: Db, opts: { appUrl?: string; clock?: () => Date; afterEnqueue?: () => void }): Notifier {
  const clock = opts.clock ?? (() => new Date());
  const appUrl = opts.appUrl;

  async function info(l: LessonSnapshot): Promise<LessonInfo & { student: { id: string; email: string | null; name: string }; teacher: { id: string; email: string | null; name: string } }> {
    const [student, teacher, subject, settings] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { id: l.studentId } }),
      db.user.findUniqueOrThrow({ where: { id: l.teacherId } }),
      db.subject.findUniqueOrThrow({ where: { id: l.subjectId } }),
      db.appSettings.findUniqueOrThrow({ where: { id: 1 } }),
    ]);
    return {
      startAt: l.startAt,
      endAt: new Date(l.startAt.getTime() + settings.slotMinutes * 60_000),
      subjectName: subject.name,
      studentName: fullName(student),
      teacherName: fullName(teacher),
      student: { id: student.id, email: student.email, name: fullName(student) },
      teacher: { id: teacher.id, email: teacher.email, name: fullName(teacher) },
    };
  }

  async function adminEmail() {
    return (await db.appSettings.findUniqueOrThrow({ where: { id: 1 } })).adminEmail;
  }

  async function handle(e: NotifyEvent): Promise<OutboxItem[]> {
    const stamp = clock().getTime();
    if ("questionId" in e) {
      // 質問機能はメールだけ（Q30回答）
      const [q, settings] = await Promise.all([
        db.question.findUnique({ where: { id: e.questionId }, include: { student: true, teacher: true } }),
        db.appSettings.findUniqueOrThrow({ where: { id: 1 } }),
      ]);
      if (!q) return [];
      const info = {
        createdAt: q.createdAt,
        studentName: fullName(q.student),
        dueAt: new Date(q.createdAt.getTime() + settings.questionDueDays * 24 * 60 * 60_000),
      };
      const key = (who: string) => `${e.type.toLowerCase()}:${q.id}:${stamp}:${who}`;
      if (e.type === "QUESTION_SUBMITTED" || e.type === "ANSWER_SUBMITTED")
        return [{ kind: e.type, dedupeKey: key("admin"), userId: null, to: settings.adminEmail, ...M.questionMail(e.type, null, info, appUrl) }];
      if (e.type === "ANSWER_APPROVED")
        return [{ kind: e.type, dedupeKey: key(q.student.id), userId: q.student.id, to: q.student.email ?? "", ...M.questionMail(e.type, fullName(q.student), info, appUrl) }];
      if (!q.teacher) return [];
      return [{ kind: e.type, dedupeKey: key(q.teacher.id), userId: q.teacher.id, to: q.teacher.email ?? "", ...M.questionMail(e.type, fullName(q.teacher), info, appUrl) }];
    }
    if (e.type === "WEEK_CONFIRMED") {
      const week = await db.week.findUniqueOrThrow({ where: { id: e.weekId } });
      const lessons = await db.lesson.findMany({
        where: { weekId: e.weekId, status: "CONFIRMED" },
        include: { student: true, teacher: true, subject: true },
        orderBy: { startAt: "asc" },
      });
      const toInfo = (l: (typeof lessons)[number]): LessonInfo => ({
        startAt: l.startAt,
        endAt: l.endAt,
        subjectName: l.subject.name,
        studentName: fullName(l.student),
        teacherName: fullName(l.teacher),
      });
      const people = new Map<string, { role: "STUDENT" | "TEACHER"; user: (typeof lessons)[number]["student"]; lessons: LessonInfo[] }>();
      for (const l of lessons) {
        for (const [role, user] of [["STUDENT", l.student], ["TEACHER", l.teacher]] as const) {
          if (!people.has(user.id)) people.set(user.id, { role, user, lessons: [] });
          people.get(user.id)!.lessons.push(toInfo(l));
        }
      }
      return [...people.values()].map(({ role, user, lessons: ls }) => ({
        kind: "WEEK_CONFIRMED",
        dedupeKey: `week-confirmed:${e.weekId}:${user.id}`,
        userId: user.id,
        to: user.email ?? "",
        preferLine: true,
        ...M.weekConfirmed(role, fullName(user), weekLabel(week.startDate), ls, appUrl),
      }));
    }
    if (e.type === "ABSENCE_REPORTED") {
      const l = await info(e.lesson);
      const key = (who: string) => `absence:${e.lesson.id}:${who}`;
      return [
        { kind: "ABSENCE_REPORTED", dedupeKey: key(l.teacher.id), userId: l.teacher.id, to: l.teacher.email ?? "", preferLine: true, ...M.absenceReported("TEACHER", l.teacher.name, l, e.reportedAt, e.late, appUrl) },
        { kind: "ABSENCE_REPORTED", dedupeKey: key("admin"), userId: null, to: await adminEmail(), preferLine: true, toAdmin: true, ...M.absenceReported("ADMIN", null, l, e.reportedAt, e.late, appUrl) },
      ];
    }

    const kind = e.type === "LESSON_ADDED" ? "ADDED" : e.type === "LESSON_CHANGED" ? "CHANGED" : "CANCELLED";
    const afterSnap = e.type === "LESSON_CHANGED" ? e.after : e.lesson;
    const after = await info(afterSnap);
    const before = e.type === "LESSON_CHANGED" ? await info(e.before) : undefined;
    const key = (who: string) => `lesson-${kind.toLowerCase()}:${afterSnap.id}:${stamp}:${who}`;
    // 当日の変更だけ LINE（仕様書「通知」）。変更前・変更後のどちらかが今日の授業なら当日の変更とする
    const today = toJst(clock()).dateKey;
    const preferLine = [after, before].some((x) => x && toJst(x.startAt).dateKey === today);
    const items: OutboxItem[] = [
      { kind: `LESSON_${kind}`, dedupeKey: key(after.student.id), userId: after.student.id, to: after.student.email ?? "", preferLine, ...M.lessonChange(kind, "STUDENT", after.student.name, after, before, appUrl) },
      { kind: `LESSON_${kind}`, dedupeKey: key(after.teacher.id), userId: after.teacher.id, to: after.teacher.email ?? "", preferLine, ...M.lessonChange(kind, "TEACHER", after.teacher.name, after, before, appUrl) },
    ];
    if (before) {
      if (before.student.id !== after.student.id)
        items.push({ kind: "LESSON_CHANGED", dedupeKey: key(before.student.id), userId: before.student.id, to: before.student.email ?? "", preferLine, ...M.lessonRemovedFromYou("STUDENT", before.student.name, before, appUrl) });
      if (before.teacher.id !== after.teacher.id)
        items.push({ kind: "LESSON_CHANGED", dedupeKey: key(before.teacher.id), userId: before.teacher.id, to: before.teacher.email ?? "", preferLine, ...M.lessonRemovedFromYou("TEACHER", before.teacher.name, before, appUrl) });
    }
    // 塾長: メールアドレスが空でも、LINE と連携していれば当日の変更は LINE で届く（宛先がなければ enqueue で除く）
    items.push({ kind: `LESSON_${kind}`, dedupeKey: key("admin"), userId: null, to: await adminEmail(), preferLine, toAdmin: true, ...M.lessonChange(kind, "ADMIN", null, after, before, appUrl) });
    return items;
  }

  return {
    async notify(e) {
      const n = await enqueue(db, await handle(e), clock());
      if (n > 0) opts.afterEnqueue?.();
    },
  };
}
