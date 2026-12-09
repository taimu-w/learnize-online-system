/**
 * 管理者の設定: 授業の曜日と時間帯。
 * 「いつもの時間帯」に加えて、曜日ごとに時間帯を変えられる（土曜だけ午前も、月曜だけ早めから、など）。
 * 1つの曜日に時間帯を複数（4つまで）持てる。下に、提出の画面での見え方を出す。
 */
import type { SettingsDto } from "../../../shared/admin-types";
import type { SlotDto } from "../../../shared/submission-types";
import {
  defaultTargetWeek,
  formatHHMM,
  hasWeekdayOverride,
  parseHHMM,
  slotsOfWeek,
  slotTimesOfDay,
  slotTimesOfWeekday,
  timeRangesOfWeekday,
  WEEKDAY_LABELS,
  type TimeRange,
} from "../../../shared/time";
import { cellClass, SlotGrid } from "../../SlotGrid";
import { SmallButton, TextInput } from "../../ui";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MAX_RANGES = 4;

type Patch = Partial<Pick<SettingsDto, "lessonWeekdays" | "dayStartTime" | "dayEndTime" | "slotMinutes" | "weekdayTimeRanges">>;

export function LessonHoursEditor({ s, onChange }: { s: SettingsDto; onChange: (patch: Patch) => void }) {
  const setRanges = (wd: number, ranges: TimeRange[] | null) => {
    const next = { ...s.weekdayTimeRanges };
    if (ranges && ranges.length > 0) next[String(wd)] = ranges;
    else delete next[String(wd)];
    onChange({ weekdayTimeRanges: next });
  };
  const toggleDay = (wd: number, on: boolean) => onChange({ lessonWeekdays: on ? [...s.lessonWeekdays, wd].sort() : s.lessonWeekdays.filter((d) => d !== wd) });

  // 見え方のプレビュー（来週の日付で）
  const previewWeek = defaultTargetWeek(new Date());
  const preview: SlotDto[] = slotsOfWeek(previewWeek, s).map((x) => ({ startAt: x.startAt.toISOString(), dateKey: x.dateKey, time: x.time }));
  const total = preview.length;

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1 text-sm font-semibold">いつもの時間帯</div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <TextInput type="time" value={s.dayStartTime} onChange={(e) => onChange({ dayStartTime: e.target.value })} />
          〜
          <TextInput type="time" value={s.dayEndTime} onChange={(e) => onChange({ dayEndTime: e.target.value })} />
          <span className="ml-4">1枠</span>
          <TextInput
            type="number"
            min={10}
            step={5}
            className="w-20"
            value={s.slotMinutes}
            onChange={(e) => onChange({ slotMinutes: Number(e.target.value) })}
          />
          分
        </div>
        <p className="mt-1 text-xs text-slate-500">
          最初の枠の開始 〜 最後の枠の終わり。1日 {slotTimesOfDay(s).length} 枠。曜日ごとに変えない曜日は、この時間帯になります。
        </p>
      </div>

      <div>
        <div className="mb-1 text-sm font-semibold">曜日ごと</div>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {WEEKDAY_ORDER.map((wd) => {
            const on = s.lessonWeekdays.includes(wd);
            const own = hasWeekdayOverride(s, wd);
            // 編集中は並べ替えない（入力の途中で行が入れ替わらないように）。保存するとサーバーで開始の早い順になる
            const ranges = own ? s.weekdayTimeRanges[String(wd)]! : timeRangesOfWeekday(s, wd);
            const count = slotTimesOfWeekday(s, wd).length;
            return (
              <li key={wd} className={`flex flex-wrap items-start gap-x-4 gap-y-2 px-3 py-2.5 text-sm ${on ? "" : "bg-slate-50"}`}>
                <label className="flex w-16 shrink-0 items-center gap-1.5 pt-1.5 font-semibold">
                  <input type="checkbox" checked={on} onChange={(e) => toggleDay(wd, e.target.checked)} />
                  <span className={wd === 6 ? "text-sky-700" : wd === 0 ? "text-rose-700" : ""}>{WEEKDAY_LABELS[wd]}</span>
                </label>
                {!on ? (
                  <span className="pt-1.5 text-slate-400">授業なし</span>
                ) : !own ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2 pt-0.5">
                    <span className="text-slate-600">
                      いつもと同じ（{s.dayStartTime}〜{s.dayEndTime}）
                    </span>
                    <SmallButton variant="secondary" onClick={() => setRanges(wd, [{ start: s.dayStartTime, end: s.dayEndTime }])}>
                      この曜日だけ変える
                    </SmallButton>
                  </div>
                ) : (
                  <div className="flex-1 space-y-1.5">
                    {ranges.map((r, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2">
                        <span
                          className={`w-9 rounded px-1 text-center text-[11px] font-bold ${isMorning(r) ? "bg-amber-100 text-amber-800" : "bg-indigo-100 text-indigo-800"}`}
                        >
                          {isMorning(r) ? "午前" : "午後"}
                        </span>
                        <TextInput
                          type="time"
                          value={r.start}
                          onChange={(e) =>
                            setRanges(
                              wd,
                              ranges.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)),
                            )
                          }
                        />
                        〜
                        <TextInput
                          type="time"
                          value={r.end}
                          onChange={(e) =>
                            setRanges(
                              wd,
                              ranges.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)),
                            )
                          }
                        />
                        {ranges.length > 1 && (
                          <button
                            type="button"
                            className="text-xs text-red-600 underline"
                            onClick={() =>
                              setRanges(
                                wd,
                                ranges.filter((_, j) => j !== i),
                              )
                            }
                          >
                            消す
                          </button>
                        )}
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-2">
                      {ranges.length < MAX_RANGES && (
                        <SmallButton variant="secondary" onClick={() => setRanges(wd, [...ranges, nextRange(ranges)])}>
                          ＋ 時間帯を足す
                        </SmallButton>
                      )}
                      <SmallButton variant="secondary" onClick={() => setRanges(wd, null)}>
                        いつもと同じに戻す
                      </SmallButton>
                    </div>
                  </div>
                )}
                {on && <span className="ml-auto pt-1.5 text-xs text-slate-500">{count}枠</span>}
              </li>
            );
          })}
        </ul>
        <p className="mt-1 text-xs text-slate-500">
          例: 土曜だけ午前も → 土曜の「この曜日だけ変える」→「＋ 時間帯を足す」で 10:00〜12:00 を加える。月曜だけ早めから → 月曜の開始を 16:00 にする。
        </p>
      </div>

      <details className="rounded-lg bg-slate-50 p-3">
        <summary className="cursor-pointer text-sm font-semibold">講師・生徒の提出の画面での見え方（1週 {total} 枠）</summary>
        <p className="mb-2 mt-1 text-xs text-slate-500">
          午前と午後の両方に枠がある週は、午前・午後で表を分け、それぞれ枠のある曜日だけを出します。日程調整の表も同じです。
        </p>
        <div className="max-w-xl">
          <SlotGrid slots={preview} renderCell={() => <div className={cellClass("empty")}>−</div>} />
        </div>
      </details>
    </div>
  );
}

const isMorning = (r: TimeRange) => (parseHHMM(r.start) ?? 0) < 12 * 60;

/** 「＋ 時間帯を足す」で入れる時間帯の初めの値: 午前が無ければ 10:00〜12:00、あれば最後の時間帯の後ろ */
function nextRange(ranges: TimeRange[]): TimeRange {
  if (!ranges.some(isMorning)) return { start: "10:00", end: "12:00" };
  const lastEnd = Math.max(...ranges.map((r) => parseHHMM(r.end) ?? 0));
  const start = Math.min(lastEnd + 60, 22 * 60);
  return { start: formatHHMM(start), end: formatHHMM(Math.min(start + 120, 23 * 60 + 30)) };
}
