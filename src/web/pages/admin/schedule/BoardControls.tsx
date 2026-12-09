/**
 * 予定表の上の切り替え（授業を見る・空いている人を見る、講師や生徒で絞り込む）
 */
import type { ScheduleBoard } from "../../../../shared/schedule-types";
import { needyStudentIds, type Labels } from "./helpers";
import type { Focus, ViewMode } from "./types";

/** 表の上の切り替え: 表示のしかた・講師や生徒で空きを絞り込む */
export function BoardControls({
  b,
  L,
  focus,
  setFocus,
  mode,
  setMode,
}: {
  b: ScheduleBoard;
  L: Labels;
  focus: Focus;
  setFocus: (f: Focus) => void;
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
}) {
  const needy = needyStudentIds(b);
  return (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-sm">
          {(
            [
              ["lessons", "授業と空き"],
              ["free", "空いている人の一覧"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-md px-3 py-1 font-semibold ${mode === m ? "bg-white text-sky-700 shadow-sm" : "text-slate-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <span className="text-xs font-semibold text-slate-500">空きを見る:</span>
        <button
          type="button"
          onClick={() => setFocus(null)}
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${!focus ? "bg-slate-800 text-white ring-slate-800" : "bg-white text-slate-600 ring-slate-300"}`}
        >
          全員
        </button>
        {b.teachers
          .filter((t) => t.submitted && !t.offByAdmin)
          .map((t) => {
            const on = focus?.kind === "teacher" && focus.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setFocus(on ? null : { kind: "teacher", id: t.id })}
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${L.color(t.id).chip} ${on ? "ring-2 ring-offset-1" : "ring-transparent opacity-80"}`}
              >
                講師 {L.teacher(t.id)}
              </button>
            );
          })}
        <select
          aria-label="生徒で絞り込む"
          className={`rounded-lg border px-2 py-1 text-xs ${focus?.kind === "student" ? "border-emerald-500 bg-emerald-50 font-semibold" : "border-slate-300 bg-white"}`}
          value={focus?.kind === "student" ? focus.id : ""}
          onChange={(e) => setFocus(e.target.value ? { kind: "student", id: e.target.value } : null)}
        >
          <option value="">生徒を選ぶ…</option>
          {b.students
            .filter((s) => s.state === "SUBMITTED")
            .map((s) => (
              <option key={s.id} value={s.id}>
                {L.full(s.id)}
                {needy.has(s.id) ? "（希望回数に届いていない）" : ""}
              </option>
            ))}
        </select>
      </div>
      <Legend focus={focus} L={L} b={b} />
    </div>
  );
}

/** 表の色の見方（絞り込んだときだけ） */
function Legend({ focus, L, b }: { focus: Focus; L: Labels; b: ScheduleBoard }) {
  if (focus?.kind === "student") {
    const s = b.students.find((x) => x.id === focus.id);
    return (
      <p className="text-xs text-slate-600">
        <Swatch className="bg-emerald-100 ring-emerald-400" /> {s ? L.full(s.id) : ""} が行けて、担当講師も空いている
        <Swatch className="ml-3 bg-amber-50 ring-amber-300" /> 生徒は行けるが担当講師が空いていない
        <span className="ml-3 text-slate-400">薄い所は生徒が行けない時間</span>
      </p>
    );
  }
  if (focus?.kind === "teacher")
    return (
      <p className="text-xs text-slate-600">
        <Swatch className={`${L.color(focus.id).tint} ring-slate-300`} /> 講師 {L.teacher(focus.id)} がシフトを出していて空いている時間
        <span className="ml-3 text-slate-400">薄い所はシフトが無いか、授業が入っている時間</span>
      </p>
    );
  return (
    <p className="text-xs text-slate-500">
      授業を押すと編集、＋で追加。色つきの名前は空いている講師（◎=講師の希望、●=生徒指定あり）、「生徒n」はその時間に行ける・まだ授業が無い生徒の数（オレンジは希望回数に届いていない生徒がいる）。点線の枠は「仮」、緑の枠は「確定」。
    </p>
  );
}
const Swatch = ({ className }: { className: string }) => <span className={`inline-block h-3 w-3 rounded-sm align-middle ring-1 ${className}`} />;
