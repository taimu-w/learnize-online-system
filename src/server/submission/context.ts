/**
 * 提出の画面で共通に使う、週の情報（締め切り、提出できるか、管理者の「今週休み」）
 */
import type { Db } from "../db.js";
import { getSettings } from "../admin/settings.js";
import { addDays, dateKeyToDate, DATE_KEY_RE, defaultTargetWeek, jstHHMM, slotsOfWeek, toJst, weekPoint } from "../../shared/time.js";
import { findWeek } from "../admin/weeks.js";
import type { SettingsDto } from "../../shared/admin-types.js";
import type { SlotDto } from "../../shared/submission-types.js";

/** 週の情報（枠、締め切り）をまとめて作る */
export async function weekContext(db: Db, weekStart: string) {
  const settings = await getSettings(db);
  const slots: SlotDto[] = slotsOfWeek(weekStart, settings).map((s) => ({
    startAt: s.startAt.toISOString(),
    dateKey: s.dateKey,
    time: s.time,
  }));
  const week = await findWeek(db, weekStart);
  return {
    settings,
    slots,
    slotSet: new Set(slots.map((s) => s.startAt)),
    week,
    teacherDeadline: weekPoint(weekStart, settings.teacherDeadlineDayOffset, settings.teacherDeadlineTime),
    studentOpen: weekPoint(weekStart, settings.studentOpenDayOffset, settings.studentOpenTime),
    studentDeadline: weekPoint(weekStart, settings.studentDeadlineDayOffset, settings.studentDeadlineTime),
  };
}

export type WeekContext = Awaited<ReturnType<typeof weekContext>>;

/** 前の週の枠（startAt）を、同じ曜日・時刻のこの週の枠に変換する */
export function shiftToThisWeek(prevStartAt: Date, weekStart: string, settings: SettingsDto): string | null {
  const target = addDays(toJst(prevStartAt).dateKey, 7);
  const time = jstHHMM(prevStartAt);
  const hit = slotsOfWeek(weekStart, settings).find((s) => s.dateKey === target && s.time === time);
  return hit ? hit.startAt.toISOString() : null;
}

/** 週の指定を確かめる。省略時は対象の週。月曜でなければ null */
export function resolveWeek(q: string | undefined, now: Date): string | null {
  if (!q) return defaultTargetWeek(now);
  if (!DATE_KEY_RE.test(q)) return null;
  const d = dateKeyToDate(q);
  if (Number.isNaN(d.getTime()) || d.getUTCDay() !== 1) return null;
  return q;
}

export async function isOffByAdmin(db: Db, weekId: string | undefined, userId: string) {
  if (!weekId) return false;
  return (await db.weekOff.findUnique({ where: { weekId_userId: { weekId, userId } } })) !== null;
}
