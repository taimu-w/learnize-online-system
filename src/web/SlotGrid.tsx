/**
 * 週の枠の表（行 = 時刻、列 = 曜日）。シフト・予定の提出の画面で使う
 */
import type { ReactNode } from "react";
import type { SlotDto } from "../shared/submission-types";
import { formatDay } from "./format";
import { sectionTableStyle, slotSections, type SlotSection } from "./slot-sections";

/**
 * 週の枠の表（行=時刻、列=日付）。スマホでも収まるように小さめに作る。
 * renderCell が返したボタンなどをマスに入れる。
 * 午前と午後の両方に枠がある週（例: 土曜だけ午前も）は、午前・午後で表を分け、
 * それぞれ枠のある曜日の列だけを出す（列の幅は週全体の表とそろえる）。
 */
export function SlotGrid({ slots, renderCell }: { slots: SlotDto[]; renderCell: (slot: SlotDto) => ReactNode }) {
  const sections = slotSections(slots);
  return (
    <div className="space-y-3">
      {sections.map((sec) => (
        <div key={sec.key}>
          {sec.label && <SectionLabel sec={sec} />}
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full table-fixed border-separate border-spacing-1 text-xs" style={sectionTableStyle(sec, "2.75rem")}>
              <thead>
                <tr>
                  <th className="w-11" />
                  {sec.days.map((d) => {
                    const { md, wd } = formatDay(d);
                    return (
                      <th key={d} className={`font-semibold ${wd === "土" ? "text-sky-700" : wd === "日" ? "text-rose-700" : "text-slate-600"}`}>
                        <div>{wd}</div>
                        <div className="font-normal text-slate-400">{md}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sec.rows.map((r) => [
                  r.gapBefore && <GapRow key={`gap-${r.time}`} cols={sec.days.length + 1} />,
                  <tr key={r.time}>
                    <td className="pr-1 text-right text-slate-500">{r.time}</td>
                    {sec.days.map((d) => {
                      const slot = sec.at(d, r.time);
                      return <td key={d}>{slot ? renderCell(slot) : null}</td>;
                    })}
                  </tr>,
                ])}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

/** 午前・午後の見出し（時間の範囲つき） */
export function SectionLabel({ sec, className = "" }: { sec: SlotSection<unknown>; className?: string }) {
  const first = sec.rows[0]?.time;
  const last = sec.rows[sec.rows.length - 1]?.time;
  return (
    <div className={`mb-1 flex items-center gap-2 text-xs ${className}`}>
      <span className={`rounded-full px-2 py-0.5 font-bold ${sec.key === "am" ? "bg-amber-100 text-amber-800" : "bg-indigo-100 text-indigo-800"}`}>
        {sec.label}
      </span>
      {first && (
        <span className="text-slate-400">
          {first}〜{last} 開始の枠
        </span>
      )}
      <span className="h-px flex-1 bg-slate-200" />
    </div>
  );
}

/** どの曜日にも枠の無い時間（お休みの時間）の区切り */
export function GapRow({ cols, className = "" }: { cols: number; className?: string }) {
  return (
    <tr aria-hidden="true">
      <td colSpan={cols} className={`py-0.5 ${className}`}>
        <div className="border-t border-dashed border-slate-300" />
      </td>
    </tr>
  );
}

export function cellClass(kind: "empty" | "on" | "strong" | "disabled", extra = "") {
  const base = "flex h-10 w-full items-center justify-center rounded-md text-xs font-semibold";
  const color = {
    empty: "bg-white ring-1 ring-slate-200 text-slate-300",
    on: "bg-sky-500 text-white",
    strong: "bg-emerald-500 text-white",
    disabled: "bg-slate-100 text-slate-300",
  }[kind];
  return `${base} ${color} ${extra}`;
}
