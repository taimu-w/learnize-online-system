/**
 * カレンダーの購読 URL（iCal）。生徒・講師が自分の授業（リフレクション・特別授業）を
 * Google カレンダーなどに取り込めるようにする。仕様は docs/spec/15-calendar.md
 */
import { randomBytes } from "node:crypto";
import type { Db } from "../db.js";
import { fullName } from "../../shared/names.js";
import { DAY_MS } from "../../shared/time.js";
import type { MyCalendarView } from "../../shared/calendar-types.js";
import { buildIcs, type IcsEvent } from "./ics.js";

/** 何日前の授業から載せるか（終わった授業もしばらくは残す） */
const DAYS_BEFORE = 30;
/** 何日先の授業まで載せるか */
const DAYS_AFTER = 120;
/** カレンダーの名前 */
const CALENDAR_NAME = "塾の授業";

/** URL に使う秘密の文字列の形（base64url で43文字） */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** 購読 URL の画面とサーバーの共通の場所 */
export const calendarFeedPath = (token: string) => `/api/calendar/${token}.ics`;

export async function getMyCalendar(db: Db, userId: string): Promise<MyCalendarView> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { calendarToken: true } });
  return { feedPath: u.calendarToken ? calendarFeedPath(u.calendarToken) : null };
}

/** 購読 URL を発行する（発行し直すと、前の URL は使えなくなる） */
export async function issueCalendarToken(db: Db, userId: string): Promise<MyCalendarView> {
  const token = randomBytes(32).toString("base64url");
  await db.user.update({ where: { id: userId }, data: { calendarToken: token } });
  return { feedPath: calendarFeedPath(token) };
}

/** 購読 URL を止める（カレンダーのアプリは次に読みに来たときから取り込めなくなる） */
export async function stopCalendarFeed(db: Db, userId: string): Promise<MyCalendarView> {
  await db.user.update({ where: { id: userId }, data: { calendarToken: null } });
  return { feedPath: null };
}

/**
 * 購読 URL の中身（.ics）。URL の文字列が合わなければ null（404 にする）。
 * 載せるのは、確定した授業（欠席・取消は載せない）と、取り消されていない特別授業（生徒は欠席の連絡をしたものを除く）
 */
export async function buildCalendarFeed(db: Db, token: string, now: Date, appUrl?: string): Promise<string | null> {
  if (!TOKEN_RE.test(token)) return null;
  const user = await db.user.findUnique({ where: { calendarToken: token } });
  if (!user || user.role === "ADMIN") return null;
  const isStudent = user.role === "STUDENT";
  const from = new Date(now.getTime() - DAYS_BEFORE * DAY_MS);
  const to = new Date(now.getTime() + DAYS_AFTER * DAY_MS);
  const home = appUrl ? `${appUrl.replace(/\/$/, "")}/${isStudent ? "student" : "teacher"}` : undefined;

  const [lessons, specials] = await Promise.all([
    db.lesson.findMany({
      where: {
        ...(isStudent ? { studentId: user.id } : { teacherId: user.id }),
        status: "CONFIRMED",
        endAt: { gte: from },
        startAt: { lt: to },
      },
      include: { subject: true, student: true },
      orderBy: { startAt: "asc" },
    }),
    db.specialLesson.findMany({
      where: {
        cancelledAt: null,
        endAt: { gte: from },
        startAt: { lt: to },
        ...(isStudent ? { students: { some: { studentId: user.id, absenceReportedAt: null } } } : { teacherId: user.id }),
      },
      include: { subject: true },
      orderBy: { startAt: "asc" },
    }),
  ]);

  const footer = (lines: string[]) => [...lines, ...(home ? ["", `アプリ: ${home}`] : [])].join("\n");
  const events: IcsEvent[] = [
    ...lessons.map((l) => ({
      uid: `lesson-${l.id}@learnize`,
      startAt: l.startAt,
      endAt: l.endAt,
      // 生徒には講師名を出さない（授業の予定・メールと同じ方針）
      summary: isStudent ? `${l.subject.name}の授業` : `${l.subject.name}の授業（${fullName(l.student)}）`,
      description: footer(isStudent ? ["欠席するときは、授業の開始1時間前までにアプリから連絡してください。", "授業のルームもアプリから入れます。"] : ["授業のルーム・振り返りはアプリから。"]),
      url: home,
      updatedAt: l.updatedAt,
    })),
    ...specials.map((s) => ({
      uid: `special-${s.id}@learnize`,
      startAt: s.startAt,
      endAt: s.endAt,
      summary: `特別授業: ${s.title}`,
      description: footer([...(s.subject ? [`教科: ${s.subject.name}`] : []), ...(s.note ? [s.note] : []), "ルームはアプリから入れます。"]),
      url: home,
      updatedAt: s.updatedAt,
    })),
  ].sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

  return buildIcs({ name: CALENDAR_NAME, events, now });
}
