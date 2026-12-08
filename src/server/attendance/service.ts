import type { Db } from "../db.js";
import { fullName } from "../submission/context.js";
import { ABSENCE_DEADLINE_MINUTES } from "../lessons/service.js";
import { addDays, jstDateTime, toJst } from "../../shared/time.js";
import type { AttendanceRow, AttendanceRule, AttendanceTotal, AttendanceView, ExtensionSource } from "../../shared/attendance-types.js";
import { prevStudentLeftAt, roomTimes, type RoomTimes } from "./room-times.js";
import { lessonsBefore } from "./prev-lesson.js";
import { closeStaleSpecialVisits } from "../special/service.js";

/**
 * 勤怠の計算（仕様書「勤怠」、docs/spec/08-attendance.md）
 * - 勤怠時間は予定の開始〜予定の終了が基本。長引いたら延長時間を足す
 *   - ルームを使った授業は、ルームの入退室から自動で決める（room-times.ts。前の授業が延びて遅れて始まった分は延長に数えない）
 *   - ルームを使わなかった授業は、講師が振り返りで入れた延長時間
 * - 開始1時間より前の欠席連絡 → 減らす（0分）。1時間を切った欠席 → 減らさない
 * - 特別授業は、生徒が欠席しても減らさない
 * - 取消（講師の都合など） → 減らす（0分）
 * - 塾長が直した分があれば、それを使う
 * 対象は「確定・欠席・取消」で、開始時刻を過ぎた授業（仮の授業とこれからの授業は入らない）
 */
export class AttendanceError extends Error {}

const MIN = 60_000;

export interface LessonForAttendance {
  startAt: Date;
  endAt: Date;
  kind: "REFLECTION" | "SPECIAL" | "MANUAL";
  status: "TENTATIVE" | "CONFIRMED" | "ABSENT" | "CANCELLED";
  absenceReportedAt: Date | null;
  attendance: { actualEndAt: Date | null; adminMinutes: number | null } | null;
}

/** 延長をどこから決めたか（ルームの記録が先。無ければ講師の入力） */
export function extensionOf(l: LessonForAttendance, room: RoomTimes | null): { minutes: number; source: ExtensionSource; delayMinutes: number } {
  if (room) return { minutes: room.extensionMinutes, source: "ROOM", delayMinutes: room.delayMinutes };
  const actualEnd = l.attendance?.actualEndAt ?? null;
  return { minutes: extensionMinutesOf(l.endAt, actualEnd), source: actualEnd ? "TEACHER" : null, delayMinutes: 0 };
}

/** 1つの授業の勤怠（純粋な計算） */
export function computeAttendance(l: LessonForAttendance, room: RoomTimes | null = null) {
  const scheduledMinutes = Math.round((l.endAt.getTime() - l.startAt.getTime()) / MIN);
  let rule: AttendanceRule;
  if (l.status === "CANCELLED") rule = "CANCELLED";
  else if (l.status === "ABSENT") {
    if (l.kind === "SPECIAL") rule = "SPECIAL_ABSENCE";
    else {
      const deadline = l.startAt.getTime() - ABSENCE_DEADLINE_MINUTES * MIN;
      // 連絡の時刻が無い欠席は、念のため減らさない側（直前）として扱う
      const late = !l.absenceReportedAt || l.absenceReportedAt.getTime() > deadline;
      rule = late ? "LATE_ABSENCE" : "EARLY_ABSENCE";
    }
  } else rule = "DONE";

  const ext = rule === "DONE" ? extensionOf(l, room) : { minutes: 0, source: null, delayMinutes: 0 };
  const extensionMinutes = ext.minutes;
  const autoMinutes = rule === "EARLY_ABSENCE" || rule === "CANCELLED" ? 0 : scheduledMinutes + extensionMinutes;
  const adminMinutes = l.attendance?.adminMinutes ?? null;
  return { rule, scheduledMinutes, extensionMinutes, extensionSource: ext.source, delayMinutes: ext.delayMinutes, autoMinutes, minutes: adminMinutes ?? autoMinutes, adminMinutes };
}

/** 期間（日本時間の日付、to を含む）の勤怠。teacherId を渡すとその講師だけ */
export async function attendanceView(db: Db, from: string, to: string, now: Date, teacherId?: string): Promise<AttendanceView> {
  if (to < from) throw new AttendanceError("期間の終わりは、始まりより後にしてください");
  await closeStaleSpecialVisits(db, now);
  const lessons = await db.lesson.findMany({
    where: {
      status: { in: ["CONFIRMED", "ABSENT", "CANCELLED"] },
      startAt: { gte: jstDateTime(from, "00:00"), lt: jstDateTime(addDays(to, 1), "00:00"), lte: now },
      ...(teacherId ? { teacherId } : {}),
    },
    include: { teacher: true, student: true, subject: true, attendance: true, roomVisits: true },
    orderBy: [{ startAt: "asc" }],
  });

  // 前の授業が延びたかを見るための、同じ講師の授業（期間の前日の分も）
  const teacherIds = teacherId ? [teacherId] : (await db.user.findMany({ where: { role: "TEACHER" }, select: { id: true } })).map((t) => t.id);
  const prevs = await lessonsBefore(db, teacherIds, jstDateTime(from, "00:00"), jstDateTime(addDays(to, 1), "00:00"));

  const rows: AttendanceRow[] = lessons.map((l) => {
    const room = roomTimes(l, l.roomVisits, now, prevStudentLeftAt(l, prevs, now));
    const c = computeAttendance(l, room);
    const actualEndAt = c.extensionSource === "ROOM" ? room!.actualEndAt : (l.attendance?.actualEndAt ?? null);
    return {
      lessonId: l.id,
      startAt: l.startAt.toISOString(),
      endAt: l.endAt.toISOString(),
      actualStartAt: c.extensionSource === "ROOM" ? room!.actualStartAt.toISOString() : null,
      actualEndAt: c.rule === "DONE" ? (actualEndAt?.toISOString() ?? null) : null,
      delayMinutes: c.delayMinutes,
      extensionSource: c.extensionSource,
      teacherId: l.teacherId,
      teacherCode: l.teacher.loginCode,
      teacherName: fullName(l.teacher),
      studentCode: l.student.loginCode,
      studentName: fullName(l.student),
      subjectName: l.subject.name,
      kind: l.kind,
      status: l.status as AttendanceRow["status"],
      rule: c.rule,
      scheduledMinutes: c.scheduledMinutes,
      extensionMinutes: c.extensionMinutes,
      autoMinutes: c.autoMinutes,
      minutes: c.minutes,
      adminMinutes: c.adminMinutes,
      adminReason: l.attendance?.adminReason ?? "",
      specialLesson: false,
    };
  });

  // 特別授業（SpecialLesson）。生徒が欠席しても減らさない。取り消した授業は入れない（0分）
  const specials = await db.specialLesson.findMany({
    where: {
      startAt: { gte: jstDateTime(from, "00:00"), lt: jstDateTime(addDays(to, 1), "00:00"), lte: now },
      ...(teacherId ? { teacherId } : {}),
    },
    include: { teacher: true, subject: true, visits: true, students: true },
    orderBy: [{ startAt: "asc" }],
  });
  for (const s of specials) {
    const room = roomTimes(s, s.visits, now, prevStudentLeftAt(s, prevs, now));
    const c = computeAttendance(
      {
        startAt: s.startAt,
        endAt: s.endAt,
        kind: "SPECIAL",
        status: s.cancelledAt ? "CANCELLED" : "CONFIRMED",
        absenceReportedAt: null,
        attendance: { actualEndAt: null, adminMinutes: s.adminMinutes },
      },
      room,
    );
    const roomUsed = c.extensionSource === "ROOM";
    rows.push({
      lessonId: s.id,
      startAt: s.startAt.toISOString(),
      endAt: s.endAt.toISOString(),
      actualStartAt: roomUsed ? room!.actualStartAt.toISOString() : null,
      actualEndAt: roomUsed && c.rule === "DONE" ? room!.actualEndAt.toISOString() : null,
      delayMinutes: c.delayMinutes,
      extensionSource: c.extensionSource,
      teacherId: s.teacherId,
      teacherCode: s.teacher.loginCode,
      teacherName: fullName(s.teacher),
      studentCode: "",
      studentName: `${s.title}（${s.students.length}人）`,
      subjectName: s.subject?.name ?? "",
      kind: "SPECIAL",
      status: s.cancelledAt ? "CANCELLED" : "CONFIRMED",
      rule: c.rule,
      scheduledMinutes: c.scheduledMinutes,
      extensionMinutes: c.extensionMinutes,
      autoMinutes: c.autoMinutes,
      minutes: c.minutes,
      adminMinutes: c.adminMinutes,
      adminReason: s.adminReason,
      specialLesson: true,
    });
  }
  rows.sort((a, b) => a.startAt.localeCompare(b.startAt));

  // 講師ごとの合計（その期間に授業がない講師も0で出す。講師1人のときはその人だけ）
  const teachers = await db.user.findMany({
    where: { role: "TEACHER", ...(teacherId ? { id: teacherId } : {}) },
    orderBy: { loginCode: "asc" },
  });
  const totals: AttendanceTotal[] = teachers.map((t) => {
    const mine = rows.filter((r) => r.teacherId === t.id);
    return {
      teacherId: t.id,
      teacherCode: t.loginCode,
      teacherName: fullName(t),
      lessonCount: mine.filter((r) => r.minutes > 0).length,
      minutes: mine.reduce((a, r) => a + r.minutes, 0),
      extensionMinutes: mine.reduce((a, r) => a + (r.adminMinutes === null ? r.extensionMinutes : 0), 0),
      adminEditCount: mine.filter((r) => r.adminMinutes !== null).length,
    };
  });
  return { from, to, totals, rows };
}

/** その月（"YYYY-MM"）の初日と末日 */
export function monthRange(month: string): { from: string; to: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AttendanceError("月の形が正しくありません（例: 2026-12）");
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { from: `${month}-01`, to: addDays(next, -1) };
}

/**
 * 講師が振り返りで入れた延長時間（分）から、実際の終了時刻を決める（勤怠タブでは入力しない）。
 * 0分なら null（予定どおり）。呼ぶ側で、自分の確定の授業で始まった後かを確かめておく。
 * - 塾長が直した授業は変えられない（塾長に連絡する）
 * - まだ来ていない時刻・その日を越える延長は入れられない
 */
export function extensionEndAt(
  lesson: { startAt: Date; endAt: Date },
  attendance: { actualEndAt: Date | null; adminMinutes: number | null } | null,
  minutes: number,
  now: Date,
): Date | null {
  if (!Number.isInteger(minutes) || minutes < 0) throw new AttendanceError("延長時間は0以上の整数（分）で入力してください");
  const actualEndAt = minutes === 0 ? null : new Date(lesson.endAt.getTime() + minutes * MIN);
  if (attendance?.adminMinutes != null) {
    if ((attendance.actualEndAt?.getTime() ?? null) === (actualEndAt?.getTime() ?? null)) return actualEndAt;
    throw new AttendanceError("塾長が勤怠を直した授業です。延長時間を変えたいときは塾長に連絡してください");
  }
  if (actualEndAt) {
    if (actualEndAt > now) throw new AttendanceError("延長時間が長すぎます（まだ来ていない時刻になります）");
    if (actualEndAt > jstDateTime(addDays(toJst(lesson.startAt).dateKey, 1), "00:00"))
      throw new AttendanceError("日をまたぐ延長は入力できません。塾長に連絡してください");
  }
  return actualEndAt;
}

/** 延長の分（実際の終了時刻 − 予定の終了。無ければ0） */
export const extensionMinutesOf = (endAt: Date, actualEndAt: Date | null) =>
  actualEndAt ? Math.max(0, Math.round((actualEndAt.getTime() - endAt.getTime()) / MIN)) : 0;

/** 塾長が勤怠を直す（理由は必須）。minutes = null で自動の計算に戻す */
export async function setAdminMinutes(db: Db, lessonId: string, minutes: number | null, reason: string, now: Date) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId } });
  const special = lesson ? null : await db.specialLesson.findUnique({ where: { id: lessonId } });
  if (!special && (!lesson || lesson.status === "TENTATIVE")) throw new AttendanceError("授業が見つかりません");
  if (minutes !== null) {
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 24 * 60) throw new AttendanceError("勤怠の分は0〜1440の整数で入力してください");
    if (!reason.trim()) throw new AttendanceError("直す理由を入力してください");
  }
  if (special) {
    await db.specialLesson.update({ where: { id: lessonId }, data: minutes === null ? { adminMinutes: null, adminReason: "" } : { adminMinutes: minutes, adminReason: reason.trim() } });
    return;
  }
  const data = minutes === null ? { adminMinutes: null, adminReason: "", adminUpdatedAt: now } : { adminMinutes: minutes, adminReason: reason.trim(), adminUpdatedAt: now };
  await db.lessonAttendance.upsert({ where: { lessonId }, update: data, create: { lessonId, ...data } });
}

// ───────── CSV ─────────

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Excel で開いても文字化けしないよう、先頭に BOM を付けた UTF-8 */
const toCsv = (rows: (string | number)[][]) => "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const hm = (iso: string) => {
  const p = toJst(new Date(iso));
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};
const EXTENSION_SOURCE_LABEL = { ROOM: "ルーム", TEACHER: "講師の入力" } as const;
const KIND_LABEL = { REFLECTION: "リフレクション", SPECIAL: "特別授業", MANUAL: "手動追加" } as const;
const STATUS_LABEL = { CONFIRMED: "確定", ABSENT: "欠席", CANCELLED: "取消" } as const;
const RULE_LABEL: Record<AttendanceRule, string> = {
  DONE: "実施",
  LATE_ABSENCE: "直前の欠席（減らさない）",
  SPECIAL_ABSENCE: "特別授業の欠席（減らさない）",
  EARLY_ABSENCE: "欠席（減らす）",
  CANCELLED: "取消（減らす）",
};

/** 明細（授業1行ずつ） */
export function detailCsv(v: AttendanceView): string {
  return toCsv([
    ["日付", "開始", "予定終了", "実際の開始", "開始の遅れ（分）", "実際の終了", "延長の記録", "講師コード", "講師", "生徒コード", "生徒", "教科", "種類", "状態", "勤怠の扱い", "予定の分", "延長の分", "自動の分", "塾長の修正（分）", "勤怠の分", "修正の理由"],
    ...v.rows.map((r) => [
      toJst(new Date(r.startAt)).dateKey,
      hm(r.startAt),
      hm(r.endAt),
      r.actualStartAt ? hm(r.actualStartAt) : "",
      r.delayMinutes || "",
      r.actualEndAt ? hm(r.actualEndAt) : "",
      r.extensionSource ? EXTENSION_SOURCE_LABEL[r.extensionSource] : "",
      r.teacherCode,
      r.teacherName,
      r.studentCode,
      r.studentName,
      r.subjectName,
      KIND_LABEL[r.kind],
      STATUS_LABEL[r.status],
      RULE_LABEL[r.rule],
      r.scheduledMinutes,
      r.extensionMinutes,
      r.autoMinutes,
      r.adminMinutes ?? "",
      r.minutes,
      r.adminReason,
    ]),
  ]);
}

/** 講師ごとの合計 */
export function summaryCsv(v: AttendanceView): string {
  return toCsv([
    ["期間", "講師コード", "講師", "授業の数", "勤怠の分", "勤怠の時間", "延長の分", "塾長の修正の数"],
    ...v.totals.map((t) => [
      `${v.from}〜${v.to}`,
      t.teacherCode,
      t.teacherName,
      t.lessonCount,
      t.minutes,
      `${Math.floor(t.minutes / 60)}:${String(t.minutes % 60).padStart(2, "0")}`,
      t.extensionMinutes,
      t.adminEditCount,
    ]),
  ]);
}
