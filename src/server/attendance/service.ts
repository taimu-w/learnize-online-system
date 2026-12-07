import type { Db } from "../db.js";
import { fullName } from "../submission/context.js";
import { ABSENCE_DEADLINE_MINUTES } from "../lessons/service.js";
import { addDays, jstDateTime, parseHHMM, toJst } from "../../shared/time.js";
import type { AttendanceRow, AttendanceRule, AttendanceTotal, AttendanceView } from "../../shared/attendance-types.js";

/**
 * 勤怠の計算（仕様書「勤怠」、docs/spec/08-attendance.md）
 * - 勤怠時間は予定の開始〜予定の終了が基本。長引いたら、講師が入力した実際の終了時刻まで（授業ルームができるまでの方法）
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

/** 1つの授業の勤怠（純粋な計算） */
export function computeAttendance(l: LessonForAttendance) {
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

  const actualEnd = l.attendance?.actualEndAt ?? null;
  const extensionMinutes = rule === "DONE" && actualEnd ? Math.max(0, Math.round((actualEnd.getTime() - l.endAt.getTime()) / MIN)) : 0;
  const autoMinutes = rule === "EARLY_ABSENCE" || rule === "CANCELLED" ? 0 : scheduledMinutes + extensionMinutes;
  const adminMinutes = l.attendance?.adminMinutes ?? null;
  return { rule, scheduledMinutes, extensionMinutes, autoMinutes, minutes: adminMinutes ?? autoMinutes, adminMinutes };
}

/** 期間（日本時間の日付、to を含む）の勤怠。teacherId を渡すとその講師だけ */
export async function attendanceView(db: Db, from: string, to: string, now: Date, teacherId?: string): Promise<AttendanceView> {
  if (to < from) throw new AttendanceError("期間の終わりは、始まりより後にしてください");
  const lessons = await db.lesson.findMany({
    where: {
      status: { in: ["CONFIRMED", "ABSENT", "CANCELLED"] },
      startAt: { gte: jstDateTime(from, "00:00"), lt: jstDateTime(addDays(to, 1), "00:00"), lte: now },
      ...(teacherId ? { teacherId } : {}),
    },
    include: { teacher: true, student: true, subject: true, attendance: true },
    orderBy: [{ startAt: "asc" }],
  });

  const rows: AttendanceRow[] = lessons.map((l) => {
    const c = computeAttendance(l);
    return {
      lessonId: l.id,
      startAt: l.startAt.toISOString(),
      endAt: l.endAt.toISOString(),
      actualEndAt: l.attendance?.actualEndAt?.toISOString() ?? null,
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
      teacherCanEdit: l.status === "CONFIRMED" && c.adminMinutes === null,
    };
  });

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
 * 講師が実際の終了時刻を入力する（長引いたとき）。null で取り消し（予定どおり）。
 * - 自分の確定の授業で、開始した後だけ
 * - 予定の終了より前・今より後・その日を越える時刻は入れられない
 * - 塾長が直した授業は変えられない（塾長に連絡する）
 */
export async function setActualEnd(db: Db, teacherId: string, lessonId: string, hhmm: string | null, now: Date) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, include: { attendance: true } });
  if (!lesson || lesson.teacherId !== teacherId) throw new AttendanceError("授業が見つかりません");
  if (lesson.status !== "CONFIRMED") throw new AttendanceError("この授業は終了時刻を入力できません（欠席・取消）");
  if (now < lesson.startAt) throw new AttendanceError("授業が始まってから入力してください");
  if (lesson.attendance?.adminMinutes != null) throw new AttendanceError("塾長が勤怠を直した授業です。変えたいときは塾長に連絡してください");

  let actualEndAt: Date | null = null;
  if (hhmm !== null) {
    if (parseHHMM(hhmm) === null) throw new AttendanceError("時刻は HH:mm の形で入力してください");
    actualEndAt = jstDateTime(toJst(lesson.startAt).dateKey, hhmm);
    if (actualEndAt < lesson.endAt) throw new AttendanceError("実際の終了時刻は、予定の終了時刻より後にしてください（早く終わった場合は入力しません）");
    if (actualEndAt > now) throw new AttendanceError("まだ来ていない時刻は入力できません");
    if (actualEndAt.getTime() === lesson.endAt.getTime()) actualEndAt = null; // 予定どおり
  }
  await db.lessonAttendance.upsert({
    where: { lessonId },
    update: { actualEndAt, teacherEnteredAt: now },
    create: { lessonId, actualEndAt, teacherEnteredAt: now },
  });
}

/** 塾長が勤怠を直す（理由は必須）。minutes = null で自動の計算に戻す */
export async function setAdminMinutes(db: Db, lessonId: string, minutes: number | null, reason: string, now: Date) {
  const lesson = await db.lesson.findUnique({ where: { id: lessonId } });
  if (!lesson || lesson.status === "TENTATIVE") throw new AttendanceError("授業が見つかりません");
  if (minutes !== null) {
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 24 * 60) throw new AttendanceError("勤怠の分は0〜1440の整数で入力してください");
    if (!reason.trim()) throw new AttendanceError("直す理由を入力してください");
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
    ["日付", "開始", "予定終了", "実際の終了", "講師コード", "講師", "生徒コード", "生徒", "教科", "種類", "状態", "勤怠の扱い", "予定の分", "延長の分", "自動の分", "塾長の修正（分）", "勤怠の分", "修正の理由"],
    ...v.rows.map((r) => [
      toJst(new Date(r.startAt)).dateKey,
      hm(r.startAt),
      hm(r.endAt),
      r.actualEndAt ? hm(r.actualEndAt) : "",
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
