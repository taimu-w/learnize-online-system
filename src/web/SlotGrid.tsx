/**
 * 週の枠の表（行 = 時刻、列 = 曜日）。シフト・予定の提出の画面で使う
 */
import { useEffect, useRef, type ReactNode } from "react";
import type { SlotDto } from "../shared/submission-types";
import { formatDay } from "./format";
import { cellPlan, slotSections, type SlotSection } from "./slot-sections";

/**
 * 週の枠の表（行=時刻、列=日付）。スマホでも収まるように小さめに作る。
 * renderCell が返したボタンなどをマスに入れる。
 * 午前と午後の両方に枠がある週（例: 土曜だけ午前も）は、午前・午後で表を分け、
 * それぞれ枠のある曜日の列だけを出す（列の幅は週全体の表とそろえる）。
 *
 * まとめて選ぶための手段（どちらも任意）:
 * - onPickGroup: 曜日・時刻の見出しを押すと、その列・行の枠（同じ午前・午後の表の中）を渡す
 * - drag: マウスで押したまま動かすと、なぞったマスに同じ操作をする（PC 向け。スマホはスクロールと区別できないのでタップだけ）
 */
export function SlotGrid({
  slots,
  renderCell,
  onPickGroup,
  drag,
}: {
  slots: SlotDto[];
  renderCell: (slot: SlotDto) => ReactNode;
  onPickGroup?: (slots: SlotDto[]) => void;
  /** begin は最初のマス（false を返すとなぞらない）、over はなぞったマス */
  drag?: { begin: (startAt: string) => boolean; over: (startAt: string) => void };
}) {
  const sections = slotSections(slots);
  const allDays = sections[0]?.allDays ?? [];
  const dragging = useRef(false);
  const last = useRef<string | null>(null);
  /** マウスで押したときは pointerdown で切り替えたので、そのあとの click は無視する */
  const swallowClick = useRef(false);

  useEffect(() => {
    const stop = () => {
      dragging.current = false;
      last.current = null;
      // click は pointerup のすぐ後に来る。グリッドの外で離したときに次の click を無視しないように戻す
      setTimeout(() => (swallowClick.current = false), 0);
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);

  const slotOf = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest?.("[data-slot]") as HTMLElement | null;
    if (!el || el.querySelector("button:disabled")) return null;
    return el.dataset.slot ?? null;
  };
  const headBtn = "w-full rounded-md py-0.5 hover:bg-sky-50 active:bg-sky-100";

  return (
    <div
      className="select-none"
      onPointerDown={(e) => {
        if (!drag || e.pointerType !== "mouse" || e.button !== 0) return;
        const s = slotOf(e.target);
        if (!s || !drag.begin(s)) return;
        e.preventDefault();
        dragging.current = true;
        last.current = s;
        swallowClick.current = true;
      }}
      onPointerOver={(e) => {
        if (!drag || !dragging.current) return;
        const s = slotOf(e.target);
        if (!s || s === last.current) return;
        last.current = s;
        drag.over(s);
      }}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full table-fixed border-separate border-spacing-1 text-xs">
          <colgroup>
            <col className="w-11" />
            {allDays.map((d) => (
              <col key={d} />
            ))}
          </colgroup>
          {sections.map((sec, si) => (
            <tbody key={sec.key}>
              {sec.label && (
                <tr>
                  <td colSpan={allDays.length + 1} className={si > 0 ? "pt-3" : ""}>
                    <SectionLabel sec={sec} className="py-0.5" />
                  </td>
                </tr>
              )}
              <tr>
                <th />
                {allDays.map((d) => {
                  const { md, wd } = formatDay(d);
                  const active = sec.days.includes(d);
                  const inner = (
                    <>
                      <div>{wd}</div>
                      <div className={`font-normal ${active ? "text-slate-400" : ""}`}>{md}</div>
                    </>
                  );
                  const group = sec.rows.map((r) => sec.at(d, r.time)).filter((x): x is SlotDto => !!x);
                  const color = !active ? "text-slate-300" : wd === "土" ? "text-sky-700" : wd === "日" ? "text-rose-700" : "text-slate-600";
                  return (
                    <th key={d} className={`font-semibold ${color}`}>
                      {onPickGroup && active ? (
                        <button type="button" className={headBtn} aria-label={`${md}（${wd}）${sec.label}をまとめて切り替える`} onClick={() => onPickGroup(group)}>
                          {inner}
                        </button>
                      ) : (
                        inner
                      )}
                    </th>
                  );
                })}
              </tr>
              {sec.rows.map((r, ri) => [
                r.gapBefore && <GapRow key={`gap-${r.time}`} cols={allDays.length + 1} />,
                <tr key={r.time}>
                  <td className="pr-1 text-right text-slate-500">
                    {onPickGroup ? (
                      <button
                        type="button"
                        className={`${headBtn} text-right`}
                        aria-label={`${r.time} をまとめて切り替える`}
                        onClick={() => onPickGroup(allDays.map((d) => sec.at(d, r.time)).filter((x): x is SlotDto => !!x))}
                      >
                        {r.time}
                      </button>
                    ) : (
                      r.time
                    )}
                  </td>
                  {allDays.map((d) => {
                    const plan = cellPlan(sec, d, ri);
                    if (plan.kind === "covered") return null;
                    if (plan.kind === "empty") return <NoSlotCell key={d} span={plan.span} />;
                    return (
                      <td key={d} data-slot={plan.slot.startAt}>
                        {renderCell(plan.slot)}
                      </td>
                    );
                  })}
                </tr>,
              ])}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

/** 枠の無いマス（縦に続くときはまとめて1つ）。点線の枠で「枠なし」と分かるようにする */
function NoSlotCell({ span }: { span: number }) {
  return (
    <td rowSpan={span} aria-hidden="true" className="rounded-md border border-dashed border-slate-200 bg-slate-50/50 text-center align-middle text-[10px] text-slate-300">
      {span >= 3 ? "枠なし" : ""}
    </td>
  );
}

/** 午前・午後の見出し（時間の範囲つき） */
export function SectionLabel({ sec, className = "" }: { sec: SlotSection<unknown>; className?: string }) {
  // 表の中の行として出す（列は週全体でそろえる）
  const first = sec.rows[0]?.time;
  const last = sec.rows[sec.rows.length - 1]?.time;
  return (
    <div className={`flex items-center gap-2 text-xs ${className}`}>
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
  const base = "flex h-10 w-full items-center justify-center rounded-md text-xs font-semibold transition-colors";
  const color = {
    empty: "bg-white ring-1 ring-slate-200 text-slate-300 hover:bg-sky-50",
    on: "bg-sky-500 text-white",
    strong: "bg-emerald-500 text-white",
    disabled: "bg-slate-100 text-slate-300",
  }[kind];
  return `${base} ${color} ${extra}`;
}

/** 締め切りまでの残り（例: 「あと1日5時間」）。過ぎていれば null */
export function timeLeft(deadline: string, now = Date.now()): string | null {
  const ms = Date.parse(deadline) - now;
  if (ms <= 0) return null;
  const min = Math.floor(ms / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `あと${d}日${h}時間`;
  if (h > 0) return `あと${h}時間${m}分`;
  return `あと${m}分`;
}

/**
 * 提出していない変更があるあいだ、タブを閉じる・再読み込みする前に確かめる
 */
export function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
}
