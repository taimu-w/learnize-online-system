import type { Db } from "../db.js";
import { dateKeyToDate } from "../../shared/time.js";

/** 日付キー（月曜）の週を取得する。まだ無ければ null */
export async function findWeek(db: Db, weekStart: string) {
  return db.week.findUnique({ where: { startDate: dateKeyToDate(weekStart) } });
}

/** 日付キー（月曜）の週を取得する。無ければ作る */
export async function getOrCreateWeek(db: Db, weekStart: string) {
  const startDate = dateKeyToDate(weekStart);
  return db.week.upsert({ where: { startDate }, update: {}, create: { startDate } });
}

/** 週の開始日（DB の日付）を日付キーに */
export function weekKey(startDate: Date): string {
  return startDate.toISOString().slice(0, 10);
}
