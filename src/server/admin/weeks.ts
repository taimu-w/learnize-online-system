import type { Db } from "../db.js";

/** 日付キー（月曜）の週を取得。なければ作る */
export async function getOrCreateWeek(db: Db, weekStart: string) {
  const startDate = new Date(`${weekStart}T00:00:00Z`);
  return db.week.upsert({ where: { startDate }, update: {}, create: { startDate } });
}

export function weekKey(startDate: Date): string {
  return startDate.toISOString().slice(0, 10);
}
