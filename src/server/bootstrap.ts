/**
 * 起動時の初期データ（教科・設定の行）。index.ts の起動のときに呼ぶ
 */
import type { Db } from "./db.js";

/** 初期データ: 教科（数学・英語）と設定の行。すでにあれば何もしない */
export async function ensureDefaults(db: Db) {
  if ((await db.subject.count()) === 0) {
    await db.subject.createMany({
      data: [
        { name: "数学", sortOrder: 0 },
        { name: "英語", sortOrder: 1 },
      ],
    });
  }
  await db.appSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  await db.spaceSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
}
