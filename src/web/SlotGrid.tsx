/**
 * 週の枠の表（行 = 時刻、列 = 曜日）。シフト・予定の提出の画面で使う
 */
import type { ReactNode } from "react";
import type { SlotDto } from "../shared/submission-types";
import { formatDay } from "./format";

/**
 * 週の枠の表（行=時刻、列=日付）。スマホでも収まるように小さめに作る。
 * renderCell が返したボタンなどをマスに入れる。
 */
export function SlotGrid({ slots, renderCell }: { slots: SlotDto[]; renderCell: (slot: SlotDto) => ReactNode }) {
  const days = [...new Set(slots.map((s) => s.dateKey))];
  const times = [...new Set(slots.map((s) => s.time))].sort();
  const byKey = new Map(slots.map((s) => [`${s.dateKey} ${s.time}`, s]));
  return (
    <div className="-mx-2 overflow-x-auto">
      <table className="w-full table-fixed border-separate border-spacing-1 text-xs">
        <thead>
          <tr>
            <th className="w-11" />
            {days.map((d) => {
              const { md, wd } = formatDay(d);
              return (
                <th key={d} className={`font-semibold ${wd === "土" ? "text-sky-700" : "text-slate-600"}`}>
                  <div>{wd}</div>
                  <div className="font-normal text-slate-400">{md}</div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {times.map((t) => (
            <tr key={t}>
              <td className="pr-1 text-right text-slate-500">{t}</td>
              {days.map((d) => {
                const slot = byKey.get(`${d} ${t}`);
                return <td key={d}>{slot ? renderCell(slot) : null}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
