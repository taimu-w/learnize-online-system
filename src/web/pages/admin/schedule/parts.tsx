/**
 * 予定表の画面で使う小さな部品（数字のカード、右の列のカード、「ありません」）
 */
import { type ReactNode } from "react";

/** 上に並べる数字のカード（tone で目立たせる） */
export function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "red" | "amber" | "sky" }) {
  const color = tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : tone === "sky" ? "text-sky-700" : "text-slate-800";
  return (
    <div className="rounded-xl bg-white px-3 py-2 shadow-sm ring-1 ring-slate-200">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-lg font-bold ${color}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/** 右の列のカード */
export function SideCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <h3 className="mb-2 text-sm font-bold">{title}</h3>
      {children}
    </div>
  );
}
/** 中身が無いとき */
export const Empty = () => <p className="text-sm text-slate-400">ありません</p>;
