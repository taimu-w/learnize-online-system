/**
 * リフレクションのルームを開けておく時間（仕様: 開始5分前から入れる。
 * 閉じるのは、予定の終了時刻を過ぎていて、生徒と講師の両方が退室した20分後）。
 * 分は管理画面の設定（SpaceSettings）。DB に依存しない純粋な関数
 */
import { MINUTE_MS } from "../../shared/time.js";

export interface RoomVisitLite {
  role: "STUDENT" | "TEACHER" | "ADMIN";
  enteredAt: Date;
  leftAt: Date | null;
}

export type RoomState = "before" | "open" | "closed";

export interface RoomWindow {
  state: RoomState;
  opensAt: Date;
  /** 閉じる予定の時刻。生徒か講師が入室中なら null（まだ決まらない） */
  closesAt: Date | null;
}


export function roomWindow(
  lesson: { startAt: Date; endAt: Date },
  visits: RoomVisitLite[],
  settings: { roomOpenMinutesBefore: number; roomCloseMinutesAfterLeave: number },
  now: Date,
): RoomWindow {
  const opensAt = new Date(lesson.startAt.getTime() - settings.roomOpenMinutesBefore * MINUTE_MS);
  // 管理者の入退室は閉じる判定に使わない（生徒と講師の両方が退室した後）
  const members = visits.filter((v) => v.role !== "ADMIN");
  const someoneInside = members.some((v) => v.leftAt === null);
  if (someoneInside) return { state: now < opensAt ? "before" : "open", opensAt, closesAt: null };
  const lastLeft = members.reduce<number>((m, v) => Math.max(m, v.leftAt!.getTime()), 0);
  const base = Math.max(lesson.endAt.getTime(), lastLeft);
  const closesAt = new Date(base + settings.roomCloseMinutesAfterLeave * MINUTE_MS);
  if (now < opensAt) return { state: "before", opensAt, closesAt };
  if (now >= closesAt) return { state: "closed", opensAt, closesAt };
  return { state: "open", opensAt, closesAt };
}
