/**
 * 週の枠の表を「午前」「午後」に分けるための計算。
 * 曜日ごとに時間帯が違う（土曜だけ午前もある、月曜だけ早めから、など）とき、
 * 午前と午後で区切って見出し（曜日の行）を出し直す。列は週全体でそろえる（同じ曜日は同じ位置）。
 * 枠の無いマスが続くところは cellPlan で1つのマス（「枠なし」）にまとめる。
 */
import { parseHHMM } from "../shared/time";

/** 午前と午後の境目（12:00） */
const NOON = 12 * 60;

export interface SlotRow {
  time: string;
  /** 前の行との間に、どの曜日にも枠の無い時間がある（例: 12:00〜17:00 のお休み） */
  gapBefore: boolean;
}

export interface SlotSection<S> {
  key: "all" | "am" | "pm";
  /** 見出し（分けないときは空） */
  label: string;
  /** この区分に枠がある日（日付キー） */
  days: string[];
  /** 週全体の日（列。どの区分でも同じ並び） */
  allDays: string[];
  rows: SlotRow[];
  /** 日付キーと時刻から枠を引く */
  at: (dateKey: string, time: string) => S | undefined;
  /** 週全体の日数（列の幅をそろえるのに使う） */
  totalDays: number;
}

/**
 * 枠を区分に分ける。午前と午後の両方に枠があるときだけ分け、
 * どちらか一方だけなら「all」の1つ（見出しなし。いままでと同じ表）を返す。
 */
export function slotSections<S extends { dateKey: string; time: string }>(slots: S[]): SlotSection<S>[] {
  const allDays = [...new Set(slots.map((s) => s.dateKey))].sort();
  const byKey = new Map(slots.map((s) => [`${s.dateKey} ${s.time}`, s]));
  const at = (d: string, t: string) => byKey.get(`${d} ${t}`);
  const step = stepOf(slots);

  const make = (key: SlotSection<S>["key"], label: string, list: S[]): SlotSection<S> => {
    const times = [...new Set(list.map((s) => s.time))].sort();
    const days = key === "all" ? allDays : allDays.filter((d) => list.some((s) => s.dateKey === d));
    const rows = times.map((time, i) => ({
      time,
      gapBefore: i > 0 && step !== null && parseHHMM(time)! - parseHHMM(times[i - 1]!)! > step,
    }));
    return { key, label, days, rows, at, allDays, totalDays: allDays.length };
  };

  const am = slots.filter((s) => parseHHMM(s.time)! < NOON);
  const pm = slots.filter((s) => parseHHMM(s.time)! >= NOON);
  if (am.length === 0 || pm.length === 0) return [make("all", "", slots)];
  return [make("am", "午前", am), make("pm", "午後", pm)];
}

/** 枠の間隔（分）: 同じ日の続いた枠の、いちばん短い間隔。分からなければ null */
function stepOf(slots: { dateKey: string; time: string }[]): number | null {
  let min: number | null = null;
  const byDay = new Map<string, number[]>();
  for (const s of slots) {
    if (!byDay.has(s.dateKey)) byDay.set(s.dateKey, []);
    byDay.get(s.dateKey)!.push(parseHHMM(s.time)!);
  }
  for (const ts of byDay.values()) {
    ts.sort((a, b) => a - b);
    for (let i = 1; i < ts.length; i++) {
      const d = ts[i]! - ts[i - 1]!;
      if (d > 0 && (min === null || d < min)) min = d;
    }
  }
  return min;
}

/** マスの出し方: 枠／枠の無いマスが続く始まり（span 行ぶんまとめる）／まとめたマスに含まれる（出さない） */
export type CellPlan<S> = { kind: "slot"; slot: S } | { kind: "empty"; span: number } | { kind: "covered" };

/**
 * 区分の中の、ある日・ある行のマスの出し方。
 * 枠の無いマスが縦に続くところは、はじめのマスに rowSpan でまとめる（区切りの行はまたがない）
 */
export function cellPlan<S>(sec: SlotSection<S>, day: string, rowIndex: number): CellPlan<S> {
  const has = (i: number) => sec.at(day, sec.rows[i]!.time) !== undefined;
  const slot = sec.at(day, sec.rows[rowIndex]!.time);
  if (slot) return { kind: "slot", slot };
  if (rowIndex > 0 && !sec.rows[rowIndex]!.gapBefore && !has(rowIndex - 1)) return { kind: "covered" };
  let span = 1;
  while (rowIndex + span < sec.rows.length && !sec.rows[rowIndex + span]!.gapBefore && !has(rowIndex + span)) span++;
  return { kind: "empty", span };
}
