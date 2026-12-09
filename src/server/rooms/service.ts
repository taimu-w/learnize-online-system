/**
 * リフレクションのルーム: 入室の条件（サーバー側で確認する）と入退室の記録、管理者の状況画面。
 * 入れるのは、その授業の講師と生徒、管理者だけ。確定した授業（欠席・取消は入れない）
 */
import type { Db } from "../db.js";
import type { User } from "../../generated/prisma/client.js";
import { personName } from "../../shared/names.js";
import { getSpaceSettings } from "../space/settings.js";
import { roomWindow, type RoomWindow } from "./window.js";
import { addDays, jstDayStart, jstHHMM, MINUTE_MS, toJst } from "../../shared/time.js";
import { roleInRoom, type Role } from "../../shared/roles.js";
import type { AdminRoomRow, LessonRoomView, RoomStateDto } from "../../shared/room-types.js";
import type { LessonFlow, LessonRoomInfo } from "../../shared/realtime-types.js";
import { AppError } from "../errors.js";

export type InsideOf = (lessonId: string) => { name: string; role: Role }[];
export type FlowOf = (lessonId: string, teacherId: string, startAt: string) => LessonFlow;
const noFlow: FlowOf = () => ({ teacherElsewhere: null, nextWaiting: null });

/** ルームに入れない・見つからないとき（status は 403 / 404 / 409） */
export class RoomError extends AppError {
  constructor(status: number, message: string) {
    super(message, status, "ROOM");
  }
}

type RoomUser = Pick<User, "id" | "role" | "isAdmin">;

/**
 * その授業のルームでの立場（講師・生徒・見守りの管理者）。入れない人は null。
 * 管理者権限を持つ講師も、自分の授業でなければ「管理者」（ADMIN）として入る（勤怠や講師の在室に数えない）
 */
export const lessonRoomRole = (l: { teacherId: string; studentId: string }, user: RoomUser) =>
  roleInRoom(user, { teacherId: l.teacherId, studentIds: [l.studentId] });

const isParticipant = (l: { teacherId: string; studentId: string }, user: RoomUser) => lessonRoomRole(l, user) !== null;

async function loadLesson(db: Db, lessonId: string) {
  return db.lesson.findUnique({
    where: { id: lessonId },
    include: { subject: true, teacher: true, student: true, roomVisits: { orderBy: { enteredAt: "asc" }, include: { user: true } } },
  });
}
type LoadedLesson = NonNullable<Awaited<ReturnType<typeof loadLesson>>>;

export function lessonInfo(l: LoadedLesson): LessonRoomInfo {
  return {
    lessonId: l.id,
    subjectName: l.subject.name,
    startAt: l.startAt.toISOString(),
    endAt: l.endAt.toISOString(),
    teacherName: personName(l.teacher),
    studentName: personName(l.student),
  };
}

/** 入れない理由（入れるなら null）。誰が入れるか・いつ入れるかをここで決める */
function blockedReason(l: LoadedLesson, user: RoomUser, w: RoomWindow): string | null {
  if (!isParticipant(l, user)) return "このルームには入れません";
  if (l.status === "ABSENT") return "この授業は欠席の連絡があったため、ルームは使えません";
  if (l.status === "CANCELLED") return "この授業は取り消されたため、ルームは使えません";
  if (l.status !== "CONFIRMED") return "この授業はまだ確定していません";
  if (w.state === "before") return `ルームには ${jstHHMM(w.opensAt)} から入れます（開始の少し前から）`;
  if (w.state === "closed") return "このルームは閉じました";
  return null;
}

/** 入室できるか確かめる。できなければ RoomError */
export async function checkLessonRoomAccess(db: Db, user: RoomUser, lessonId: string, now: Date) {
  const l = await loadLesson(db, lessonId);
  if (!l) throw new RoomError(404, "授業が見つかりません");
  const settings = await getSpaceSettings(db);
  const w = roomWindow(l, l.roomVisits, settings, now);
  const reason = blockedReason(l, user, w);
  if (reason) throw new RoomError(isParticipant(l, user) ? 409 : 403, reason);
  return { lesson: l, info: lessonInfo(l), window: w, role: lessonRoomRole(l, user)! };
}

/** 入る前の画面の情報（入れない場合も理由を返す。関係のない人には 403） */
export async function lessonRoomView(db: Db, user: RoomUser, lessonId: string, now: Date, insideOf: InsideOf, flowOf: FlowOf = noFlow): Promise<LessonRoomView> {
  const l = await loadLesson(db, lessonId);
  if (!l) throw new RoomError(404, "授業が見つかりません");
  if (!isParticipant(l, user)) throw new RoomError(403, "このルームには入れません");
  const settings = await getSpaceSettings(db);
  const w = roomWindow(l, l.roomVisits, settings, now);
  return {
    ...lessonInfo(l),
    state: w.state,
    opensAt: w.opensAt.toISOString(),
    closesAt: w.closesAt?.toISOString() ?? null,
    blockedReason: blockedReason(l, user, w),
    myRole: lessonRoomRole(l, user)!,
    inside: insideOf(l.id),
    flow: flowOf(l.id, l.teacherId, l.startAt.toISOString()),
  };
}

/** 入室を記録する。user.role はルームでの立場（lessonRoomRole） */
export async function openVisit(db: Db, lessonId: string, user: Pick<User, "id" | "role">, now: Date) {
  const v = await db.lessonRoomVisit.create({ data: { lessonId, userId: user.id, role: user.role, enteredAt: now } });
  return v.id;
}

export async function closeVisit(db: Db, visitId: string, now: Date) {
  await db.lessonRoomVisit.updateMany({ where: { id: visitId, leftAt: null }, data: { leftAt: now } });
}

/** サーバーが起動したとき: 前の起動で閉じていない入室の記録を閉じる（接続はもう切れている） */
export async function closeDanglingVisits(db: Db, now: Date) {
  const r = await db.lessonRoomVisit.updateMany({ where: { leftAt: null }, data: { leftAt: now } });
  return r.count;
}

/** 予定の終了後に生徒が最後に退室した時刻（延長の目安）。予定どおりに終わった、または入室中なら null */
export function studentLeftAfterEnd(l: { endAt: Date; roomVisits: { role: Role; leftAt: Date | null }[] }): Date | null {
  const student = l.roomVisits.filter((v) => v.role === "STUDENT");
  if (student.length === 0 || student.some((v) => v.leftAt === null)) return null;
  const last = Math.max(...student.map((v) => v.leftAt!.getTime()));
  return last > l.endAt.getTime() ? new Date(last) : null;
}

/** 管理者: その日（日本時間）のリフレクションのルームの状況 */
export async function adminRooms(db: Db, dateKey: string, now: Date, insideOf: InsideOf): Promise<AdminRoomRow[]> {
  const settings = await getSpaceSettings(db);
  const lessons = await db.lesson.findMany({
    where: { startAt: { gte: jstDayStart(dateKey), lt: jstDayStart(addDays(dateKey, 1)) }, status: { not: "TENTATIVE" } },
    include: { subject: true, teacher: true, student: true, roomVisits: { orderBy: { enteredAt: "asc" }, include: { user: true } } },
    orderBy: [{ startAt: "asc" }, { teacherId: "asc" }],
  });
  return lessons.map((l) => {
    const w = roomWindow(l, l.roomVisits, settings, now);
    const inside = insideOf(l.id);
    const state: RoomStateDto = l.status === "CONFIRMED" ? w.state : "closed";
    return {
      lessonId: l.id,
      startAt: l.startAt.toISOString(),
      endAt: l.endAt.toISOString(),
      subjectName: l.subject.name,
      teacherName: personName(l.teacher),
      studentName: personName(l.student),
      lessonStatus: l.status,
      state,
      opensAt: w.opensAt.toISOString(),
      closesAt: w.closesAt?.toISOString() ?? null,
      inside,
      inClass: inside.some((p) => p.role === "TEACHER") && inside.some((p) => p.role === "STUDENT"),
      visits: l.roomVisits.map((v) => ({
        name: personName(v.user),
        role: v.role,
        enteredAt: v.enteredAt.toISOString(),
        leftAt: v.leftAt?.toISOString() ?? null,
      })),
      studentLeftAfterEnd: studentLeftAfterEnd(l)?.toISOString() ?? null,
    };
  });
}

/**
 * 自分のルーム（自習室の扉・ホームのボタン）: 今日の確定した授業のうち、閉じていないもの。
 * 開く前のものは、開く時刻が soonMinutes 以内のものだけ
 */
export async function myOpenRooms(db: Db, user: Pick<User, "id" | "role">, now: Date, soonMinutes = 60) {
  if (user.role === "ADMIN") return [];
  const settings = await getSpaceSettings(db);
  const today = toJst(now).dateKey;
  const lessons = await db.lesson.findMany({
    where: {
      ...(user.role === "STUDENT" ? { studentId: user.id } : { teacherId: user.id }),
      status: "CONFIRMED",
      startAt: { gte: jstDayStart(addDays(today, -1)), lt: jstDayStart(addDays(today, 1)) },
    },
    include: { subject: true, student: true, roomVisits: true },
    orderBy: { startAt: "asc" },
  });
  return lessons
    .map((l) => ({ l, w: roomWindow(l, l.roomVisits, settings, now) }))
    .filter(({ w }) => w.state === "open" || (w.state === "before" && w.opensAt.getTime() - now.getTime() <= soonMinutes * MINUTE_MS))
    .map(({ l, w }) => ({
      lessonId: l.id,
      label: `${jstHHMM(l.startAt)} ${l.subject.name}${user.role === "TEACHER" ? ` ${personName(l.student)}` : ""}`,
      startAt: l.startAt.toISOString(),
      state: w.state,
      opensAt: w.opensAt.toISOString(),
    }));
}

/** ホームの授業カードに出すルームの状態（授業ごと） */
export async function roomStatesFor(db: Db, lessonIds: string[], now: Date) {
  if (lessonIds.length === 0) return new Map<string, { state: RoomStateDto; opensAt: string }>();
  const settings = await getSpaceSettings(db);
  const lessons = await db.lesson.findMany({ where: { id: { in: lessonIds } }, include: { roomVisits: true } });
  return new Map(
    lessons.map((l) => {
      const w = roomWindow(l, l.roomVisits, settings, now);
      return [l.id, { state: l.status === "CONFIRMED" ? w.state : ("closed" as RoomStateDto), opensAt: w.opensAt.toISOString() }];
    }),
  );
}
