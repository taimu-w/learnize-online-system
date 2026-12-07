import { addDays, toJst, WEEKDAY_LABELS } from "../shared/time";

/** 例: 12/12（土）15:00 */
export function formatDateTime(iso: string): string {
  const p = toJst(new Date(iso));
  return `${p.month}/${p.day}（${WEEKDAY_LABELS[p.weekday]}）${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** 例: 12/14（月）〜12/19（土）の週 */
export function formatWeek(weekStart: string): string {
  const f = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
  return `${f(weekStart)}（月）〜${f(addDays(weekStart, 6))}（日）の週`;
}

export function formatDay(dateKey: string): { md: string; wd: string } {
  const wd = WEEKDAY_LABELS[new Date(`${dateKey}T00:00:00Z`).getUTCDay()]!;
  return { md: `${Number(dateKey.slice(5, 7))}/${Number(dateKey.slice(8, 10))}`, wd };
}
