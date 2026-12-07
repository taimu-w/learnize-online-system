/** 自習室を開く時間（曜日ごと）。DB に依存しない純粋な関数 */
import { z } from "zod";
import { addDays, jstDateTime, parseHHMM, toJst } from "../../shared/time.js";

export interface StudyHour {
  /** 0=日 … 6=土 */
  weekday: number;
  open: string;
  close: string;
}

const hhmm = z.string().refine((s) => parseHHMM(s) !== null, "時刻は HH:mm の形で入力してください");

export const StudyHoursSchema = z
  .array(z.object({ weekday: z.number().int().min(0).max(6), open: hhmm, close: hhmm }))
  .max(7)
  .superRefine((hours, ctx) => {
    const seen = new Set<number>();
    for (const h of hours) {
      if (seen.has(h.weekday)) ctx.addIssue({ code: "custom", message: "同じ曜日が2回あります" });
      seen.add(h.weekday);
      if (parseHHMM(h.open)! >= parseHHMM(h.close)!) ctx.addIssue({ code: "custom", message: "自習室の閉める時刻は、開ける時刻より後にしてください" });
    }
  });

/** DB の JSON を読む（形が違う行は捨てる） */
export function parseStudyHours(json: unknown): StudyHour[] {
  const r = StudyHoursSchema.safeParse(json);
  return r.success ? [...r.data].sort((a, b) => a.weekday - b.weekday) : [];
}

export interface StudyRoomStatus {
  open: boolean;
  /** 開いているとき: 閉まる時刻 */
  closesAt: Date | null;
  /** 閉まっているとき: 次に開く時刻（7日以内に無ければ null） */
  nextOpensAt: Date | null;
}

export function studyRoomStatus(hours: StudyHour[], now: Date): StudyRoomStatus {
  const today = toJst(now).dateKey;
  for (let d = 0; d <= 7; d++) {
    const dateKey = addDays(today, d);
    const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
    const h = hours.find((x) => x.weekday === weekday);
    if (!h) continue;
    const openAt = jstDateTime(dateKey, h.open);
    const closeAt = jstDateTime(dateKey, h.close);
    if (now >= closeAt) continue;
    if (now >= openAt) return { open: true, closesAt: closeAt, nextOpensAt: null };
    return { open: false, closesAt: null, nextOpensAt: openAt };
  }
  return { open: false, closesAt: null, nextOpensAt: null };
}
