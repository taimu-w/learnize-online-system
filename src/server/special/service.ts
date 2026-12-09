/**
 * 特別授業（仕様書: 日時・講師・対象生徒を自由に登録できる。10人程度。通話は Daily）。
 * - 登録・変更・取消は管理者だけ。対象の生徒と講師にメールで知らせる
 * - 生徒は始まる前まで欠席の連絡ができる（1時間を切っても欠席扱い）。生徒が欠席しても講師の勤怠は減らさない
 * - ルームはリフレクションと同じ時間に開く（開始の少し前〜両方が退室した少し後。管理画面の設定）
 * - 入れるのは講師・対象の生徒（欠席の連絡をした生徒は入れない）・管理者。サーバーで確かめてから Daily のトークンを渡す
 * - 入退室はルームの画面からの合図で記録する（勤怠の延長と、Daily の無料枠の目安に使う）
 */
import { z } from "zod";
import type { Db } from "../db.js";
import type { User } from "../../generated/prisma/client.js";
import { codeAndName, fullName, personName } from "../../shared/names.js";
import { getSpaceSettings } from "../space/settings.js";
import { roomWindow, type RoomWindow } from "../rooms/window.js";
import { RoomError } from "../rooms/service.js";
import { ABSENCE_DEADLINE_MINUTES } from "../lessons/service.js";
import type { DailyProvider } from "../rtc/daily.js";
import { addDays, jstDateTime, jstDayStart, jstHHMM, jstMonthStart, HOUR_MS, MINUTE_MS, parseHHMM, shiftMonth, toJst } from "../../shared/time.js";
import {
  DAILY_FREE_MINUTES,
  SPECIAL_MAX_STUDENTS,
  type AdminSpecialDto,
  type AdminSpecialView,
  type MySpecialDto,
  type SpecialJoinResult,
  type SpecialRoomView,
} from "../../shared/special-types.js";
import { roleInRoom, type Role } from "../../shared/roles.js";
import { AppError } from "../errors.js";
import { dateKeySchema } from "../schemas.js";
import { SUBJECT_ORDER } from "../admin/subjects.js";

/** 特別授業の操作ができないとき（409） */
export class SpecialError extends AppError {
  constructor(message: string) {
    super(message, 409, "SPECIAL");
  }
}

/** ルームの画面からの「まだいます」の合図がこれより途絶えたら、退室したとみなす */
export const HEARTBEAT_TIMEOUT_MS = 90_000;
/** Daily のルームとトークンを使える時間（延長しても切れないよう、予定の終了の3時間後まで） */
const DAILY_ROOM_GRACE_MS = 3 * HOUR_MS;
/** 特別授業のルーム（Daily）に同時に入れる人数 */
const DAILY_MAX_PARTICIPANTS = SPECIAL_MAX_STUDENTS + 5;

export const SpecialInputSchema = z.object({
  title: z.string().trim().min(1, "名前を入力してください").max(60, "名前は60文字までにしてください"),
  subjectId: z.string().nullable(),
  date: dateKeySchema("日付を選んでください"),
  start: z.string().regex(/^\d{2}:\d{2}$/, "開始の時刻を選んでください"),
  end: z.string().regex(/^\d{2}:\d{2}$/, "終了の時刻を選んでください"),
  teacherId: z.string().min(1, "講師を選んでください"),
  studentIds: z.array(z.string()).min(1, "対象の生徒を選んでください").max(SPECIAL_MAX_STUDENTS, `対象の生徒は${SPECIAL_MAX_STUDENTS}人までにしてください`),
  note: z.string().max(1000, "メモは1000文字までにしてください").default(""),
});
export type SpecialInputParsed = z.infer<typeof SpecialInputSchema>;

async function validate(db: Db, input: SpecialInputParsed) {
  const s = parseHHMM(input.start);
  const e = parseHHMM(input.end);
  if (s === null || e === null) throw new SpecialError("時刻の形が正しくありません");
  if (e <= s) throw new SpecialError("終了は開始より後にしてください");
  const teacher = await db.user.findUnique({ where: { id: input.teacherId } });
  if (!teacher || teacher.role !== "TEACHER") throw new SpecialError("講師が見つかりません");
  const ids = [...new Set(input.studentIds)];
  const students = await db.user.findMany({ where: { id: { in: ids }, role: "STUDENT" } });
  if (students.length !== ids.length) throw new SpecialError("見つからない生徒がいます");
  if (input.subjectId && !(await db.subject.findUnique({ where: { id: input.subjectId } }))) throw new SpecialError("教科が見つかりません");
  return {
    startAt: jstDateTime(input.date, input.start),
    endAt: jstDateTime(input.date, input.end),
    studentIds: ids,
  };
}

export async function createSpecial(db: Db, input: SpecialInputParsed) {
  const v = await validate(db, input);
  const l = await db.specialLesson.create({
    data: {
      title: input.title,
      subjectId: input.subjectId,
      startAt: v.startAt,
      endAt: v.endAt,
      teacherId: input.teacherId,
      note: input.note.trim(),
      students: { create: v.studentIds.map((studentId) => ({ studentId })) },
    },
  });
  return l;
}

/** 変更。外れた生徒・前の講師を返す（知らせるため）。残る生徒の欠席の連絡はそのまま */
export async function updateSpecial(db: Db, id: string, input: SpecialInputParsed) {
  const before = await db.specialLesson.findUnique({ where: { id }, include: { students: true } });
  if (!before) throw new SpecialError("特別授業が見つかりません");
  if (before.cancelledAt) throw new SpecialError("取り消した特別授業は変えられません");
  const v = await validate(db, input);
  const removed = before.students.map((s) => s.studentId).filter((sid) => !v.studentIds.includes(sid));
  const added = v.studentIds.filter((sid) => !before.students.some((s) => s.studentId === sid));
  await db.$transaction([
    db.specialLessonStudent.deleteMany({ where: { specialLessonId: id, studentId: { in: removed } } }),
    db.specialLessonStudent.createMany({ data: added.map((studentId) => ({ specialLessonId: id, studentId })) }),
    db.specialLesson.update({
      where: { id },
      data: { title: input.title, subjectId: input.subjectId, startAt: v.startAt, endAt: v.endAt, teacherId: input.teacherId, note: input.note.trim() },
    }),
  ]);
  return { removedStudentIds: removed, previousTeacherId: before.teacherId !== input.teacherId ? before.teacherId : null };
}

export async function cancelSpecial(db: Db, id: string, now: Date) {
  const l = await db.specialLesson.findUnique({ where: { id } });
  if (!l) throw new SpecialError("特別授業が見つかりません");
  if (l.cancelledAt) throw new SpecialError("すでに取り消しています");
  await db.specialLesson.update({ where: { id }, data: { cancelledAt: now } });
}

export async function deleteSpecial(db: Db, id: string) {
  const r = await db.specialLesson.deleteMany({ where: { id } });
  if (r.count === 0) throw new SpecialError("特別授業が見つかりません");
}

/** 生徒の欠席の連絡（始まる前まで。1時間を切っても欠席扱いで、late で知らせる） */
export async function reportSpecialAbsence(db: Db, studentId: string, id: string, now: Date) {
  const seat = await db.specialLessonStudent.findUnique({ where: { specialLessonId_studentId: { specialLessonId: id, studentId } }, include: { specialLesson: true } });
  if (!seat) throw new SpecialError("特別授業が見つかりません");
  const l = seat.specialLesson;
  if (l.cancelledAt) throw new SpecialError("この特別授業は取り消されました");
  if (seat.absenceReportedAt) throw new SpecialError("すでに欠席の連絡をしています");
  if (now >= l.startAt) throw new SpecialError("授業が始まった後は欠席の連絡ができません。管理者に連絡してください");
  await db.specialLessonStudent.update({ where: { specialLessonId_studentId: { specialLessonId: id, studentId } }, data: { absenceReportedAt: now } });
  return { late: now.getTime() > l.startAt.getTime() - ABSENCE_DEADLINE_MINUTES * MINUTE_MS };
}

// ───────── 入退室 ─────────

/** 合図が途絶えた入室を、最後の合図の時刻で閉じる */
export async function closeStaleSpecialVisits(db: Db, now: Date) {
  // 退室の時刻は最後の合図の時刻（人ごとに違うので1件ずつ。件数は少ない）
  const stale = await db.specialRoomVisit.findMany({ where: { leftAt: null, lastSeenAt: { lt: new Date(now.getTime() - HEARTBEAT_TIMEOUT_MS) } } });
  for (const v of stale) await db.specialRoomVisit.update({ where: { id: v.id }, data: { leftAt: v.lastSeenAt } });
}

async function loadSpecial(db: Db, id: string) {
  return db.specialLesson.findUnique({
    where: { id },
    include: { subject: true, teacher: true, students: { include: { student: true } }, visits: { include: { user: true }, orderBy: { enteredAt: "asc" } } },
  });
}
type LoadedSpecial = NonNullable<Awaited<ReturnType<typeof loadSpecial>>>;

const insideOf = (l: Pick<LoadedSpecial, "visits">) =>
  l.visits.filter((v) => v.leftAt === null).map((v) => ({ name: personName(v.user), role: v.role as Role }));

type RoomUser = Pick<User, "id" | "role" | "isAdmin">;

/** 特別授業のルームでの立場（講師・生徒・見守りの管理者）。入れない人は null */
const specialRoomRole = (l: LoadedSpecial, user: RoomUser) =>
  roleInRoom(user, { teacherId: l.teacherId, studentIds: l.students.map((s) => s.studentId) });

function blockedReason(l: LoadedSpecial, user: RoomUser, w: RoomWindow): string | null {
  const seat = l.students.find((s) => s.studentId === user.id);
  if (specialRoomRole(l, user) === null) return "このルームには入れません";
  if (l.cancelledAt) return "この特別授業は取り消されました";
  if (seat?.absenceReportedAt) return "欠席の連絡をした特別授業です";
  if (w.state === "before") {
    return `ルームには ${jstHHMM(w.opensAt)} から入れます（開始の少し前から）`;
  }
  if (w.state === "closed") return "このルームは閉じました";
  return null;
}

const isMember = (l: LoadedSpecial, user: RoomUser) => specialRoomRole(l, user) !== null;

export async function specialRoomView(db: Db, daily: DailyProvider, user: RoomUser, id: string, now: Date): Promise<SpecialRoomView> {
  await closeStaleSpecialVisits(db, now);
  const l = await loadSpecial(db, id);
  if (!l) throw new RoomError(404, "特別授業が見つかりません");
  if (!isMember(l, user)) throw new RoomError(403, "このルームには入れません");
  const w = roomWindow(l, l.visits, await getSpaceSettings(db), now);
  return {
    id: l.id,
    title: l.title,
    subjectName: l.subject?.name ?? null,
    startAt: l.startAt.toISOString(),
    endAt: l.endAt.toISOString(),
    teacherName: personName(l.teacher),
    studentCount: l.students.filter((s) => !s.absenceReportedAt).length,
    state: l.cancelledAt ? "closed" : w.state,
    opensAt: w.opensAt.toISOString(),
    closesAt: w.closesAt?.toISOString() ?? null,
    blockedReason: blockedReason(l, user, w),
    myRole: specialRoomRole(l, user)!,
    dailyConfigured: daily.configured,
    inside: insideOf(l),
  };
}

/** ルームに入る: 入れるか確かめ、Daily のルームとトークンを用意し、入室を記録する */
export async function joinSpecial(db: Db, daily: DailyProvider, account: Pick<User, "id" | "role" | "isAdmin" | "familyName" | "givenName">, id: string, now: Date): Promise<SpecialJoinResult> {
  await closeStaleSpecialVisits(db, now);
  const l = await loadSpecial(db, id);
  if (!l) throw new RoomError(404, "特別授業が見つかりません");
  const w = roomWindow(l, l.visits, await getSpaceSettings(db), now);
  const reason = blockedReason(l, account, w);
  if (reason) throw new RoomError(isMember(l, account) ? 409 : 403, reason);
  // このルームでの立場（自分の特別授業でない管理者は ADMIN＝見守り）
  const user = { ...account, role: specialRoomRole(l, account)! };
  if (!daily.configured) throw new RoomError(503, "特別授業のルームは準備中です（Daily の設定がまだです）。管理者に連絡してください");
  const roomName = l.dailyRoomName ?? `learnize-${l.id}`;
  const expiresAt = new Date(Math.max(l.endAt.getTime(), now.getTime()) + DAILY_ROOM_GRACE_MS);
  const url = await daily.ensureRoom(roomName, { expiresAt, maxParticipants: DAILY_MAX_PARTICIPANTS });
  if (!l.dailyRoomName) await db.specialLesson.update({ where: { id }, data: { dailyRoomName: roomName } });
  const token = await daily.token({
    roomName,
    userId: user.id,
    userName: user.role === "ADMIN" ? (account.role === "ADMIN" ? "管理者" : `管理者 ${personName(account as { familyName: string; givenName: string; role: Role })}`) : personName(user as { familyName: string; givenName: string; role: Role }),
    owner: user.role === "TEACHER",
    screenshare: user.role === "TEACHER",
    videoOff: user.role === "ADMIN",
    expiresAt,
  });
  // 同じ人の前の入室（別の画面など）は閉じる
  await db.specialRoomVisit.updateMany({ where: { specialLessonId: id, userId: user.id, leftAt: null }, data: { leftAt: now } });
  const visit = await db.specialRoomVisit.create({ data: { specialLessonId: id, userId: user.id, role: user.role, enteredAt: now, lastSeenAt: now } });
  return { url, token, visitId: visit.id };
}

/** ルームの画面からの「まだいます」の合図（30秒ごと） */
export async function specialHeartbeat(db: Db, userId: string, visitId: string, now: Date) {
  const r = await db.specialRoomVisit.updateMany({ where: { id: visitId, userId, leftAt: null }, data: { lastSeenAt: now } });
  return r.count > 0;
}

export async function leaveSpecial(db: Db, userId: string, visitId: string, now: Date) {
  await db.specialRoomVisit.updateMany({ where: { id: visitId, userId, leftAt: null }, data: { leftAt: now, lastSeenAt: now } });
}

// ───────── 一覧 ─────────

const minutesOf = (visits: { enteredAt: Date; leftAt: Date | null }[], now: Date, from?: Date, to?: Date) =>
  Math.round(
    visits.reduce((sum, v) => {
      const s = Math.max(v.enteredAt.getTime(), from?.getTime() ?? -Infinity);
      const e = Math.min((v.leftAt ?? now).getTime(), to?.getTime() ?? Infinity);
      return sum + Math.max(0, e - s);
    }, 0) / MINUTE_MS,
  );

/**
 * 月（"2026-12"、日本時間）の Daily の通話の目安: その月に開いていたルームの画面の時間の合計（人数×時間）と、特別授業ごとの分。
 * 管理画面の「外部サービス」に出す（src/server/external/service.ts）
 */
export async function dailyUsageOfMonth(db: Db, month: string, now: Date) {
  await closeStaleSpecialVisits(db, now);
  const monthStart = jstMonthStart(month);
  const nextMonth = jstMonthStart(shiftMonth(month, 1));
  const visits = await db.specialRoomVisit.findMany({
    where: { enteredAt: { lt: nextMonth }, OR: [{ leftAt: null }, { leftAt: { gte: monthStart } }] },
    include: { specialLesson: true },
  });
  const byLesson = new Map<string, { id: string; title: string; startAt: string; cancelled: boolean; visits: typeof visits }>();
  for (const v of visits) {
    const l = v.specialLesson;
    const row = byLesson.get(l.id) ?? { id: l.id, title: l.title, startAt: l.startAt.toISOString(), cancelled: !!l.cancelledAt, visits: [] };
    row.visits.push(v);
    byLesson.set(l.id, row);
  }
  return {
    minutes: minutesOf(visits, now, monthStart, nextMonth),
    freeMinutes: DAILY_FREE_MINUTES,
    lessons: [...byLesson.values()]
      .map(({ visits: vs, ...l }) => ({ ...l, minutes: minutesOf(vs, now, monthStart, nextMonth) }))
      .sort((a, b) => a.startAt.localeCompare(b.startAt)),
  };
}

/** 管理者: 期間の特別授業（日本時間の日付、to を含む） */
export async function adminSpecials(db: Db, daily: DailyProvider, from: string, to: string, now: Date): Promise<AdminSpecialView> {
  await closeStaleSpecialVisits(db, now);
  const settings = await getSpaceSettings(db);
  const lessons = await db.specialLesson.findMany({
    where: { startAt: { gte: jstDayStart(from), lt: jstDayStart(addDays(to, 1)) } },
    include: { subject: true, teacher: true, students: { include: { student: true }, orderBy: { student: { loginCode: "asc" } } }, visits: { include: { user: true } } },
    orderBy: { startAt: "asc" },
  });
  const rows: AdminSpecialDto[] = lessons.map((l) => {
    const w = roomWindow(l, l.visits, settings, now);
    return {
      id: l.id,
      title: l.title,
      subjectId: l.subjectId,
      subjectName: l.subject?.name ?? null,
      startAt: l.startAt.toISOString(),
      endAt: l.endAt.toISOString(),
      teacherId: l.teacherId,
      teacherName: fullName(l.teacher),
      note: l.note,
      cancelled: !!l.cancelledAt,
      students: l.students.map((s) => ({ id: s.studentId, code: s.student.loginCode, name: fullName(s.student), absenceReportedAt: s.absenceReportedAt?.toISOString() ?? null })),
      room: { state: l.cancelledAt ? "closed" : w.state, opensAt: w.opensAt.toISOString(), closesAt: w.closesAt?.toISOString() ?? null },
      inside: insideOf(l),
    };
  });
  const [teachers, students, subjects] = await Promise.all([
    db.user.findMany({ where: { role: "TEACHER" }, orderBy: { loginCode: "asc" } }),
    db.user.findMany({ where: { role: "STUDENT" }, orderBy: { loginCode: "asc" } }),
    db.subject.findMany({ orderBy: SUBJECT_ORDER }),
  ]);
  return {
    lessons: rows,
    dailyConfigured: daily.configured,
    teachers: teachers.map((t) => ({ id: t.id, name: codeAndName(t) })),
    students: students.map((s) => ({ id: s.id, name: codeAndName(s) })),
    subjects: subjects.map((s) => ({ id: s.id, name: s.name })),
  };
}

/** 生徒・講師: 前日から先の特別授業（取り消したものも、終わるまでは出す） */
export async function mySpecials(db: Db, user: Pick<User, "id" | "role">, now: Date): Promise<MySpecialDto[]> {
  if (user.role === "ADMIN") return [];
  const settings = await getSpaceSettings(db);
  const today = toJst(now).dateKey;
  const lessons = await db.specialLesson.findMany({
    where: {
      endAt: { gte: jstDayStart(addDays(today, -1)) },
      ...(user.role === "TEACHER" ? { teacherId: user.id } : { students: { some: { studentId: user.id } } }),
    },
    include: { subject: true, students: { include: { student: true }, orderBy: { student: { loginCode: "asc" } } }, visits: true },
    orderBy: { startAt: "asc" },
  });
  return lessons.map((l) => {
    const seat = l.students.find((s) => s.studentId === user.id);
    const w = roomWindow(l, l.visits, settings, now);
    return {
      id: l.id,
      title: l.title,
      subjectName: l.subject?.name ?? null,
      startAt: l.startAt.toISOString(),
      endAt: l.endAt.toISOString(),
      note: l.note,
      cancelled: !!l.cancelledAt,
      absent: !!seat?.absenceReportedAt,
      canReportAbsence: user.role === "STUDENT" && !!seat && !seat.absenceReportedAt && !l.cancelledAt && now < l.startAt,
      students: user.role === "TEACHER" ? l.students.map((s) => ({ name: fullName(s.student), absent: !!s.absenceReportedAt })) : null,
      room: l.cancelledAt || seat?.absenceReportedAt ? null : { state: w.state, opensAt: w.opensAt.toISOString() },
    };
  });
}
