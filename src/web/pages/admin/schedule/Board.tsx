/**
 * 週の予定表（行 = 時刻、列 = 曜日）。マスごとに授業、または空いている講師・行ける生徒を出す。
 * マスを押すと授業の追加、授業を押すと編集
 */
import { formatDay } from "../../../format";
import { toJst } from "../../../../shared/time";
import type { BoardLesson, ScheduleBoard } from "../../../../shared/schedule-types";
import type { SlotDto } from "../../../../shared/submission-types";
import { freeStudents, freeTeachers, inSlot, isActive, needyStudentIds, offSlotTime, teachersOfStudent, type Labels } from "./helpers";
import type { Focus, ViewMode } from "./types";
import { WarnIcon } from "../../../icons";
import { GapRow, SectionLabel } from "../../../SlotGrid";
import { cellPlan, slotSections } from "../../../slot-sections";

/** 週の予定表。focus で講師・生徒を絞ると、その人の空きに色を付ける */
export function Board({
  b,
  L,
  focus,
  mode,
  onNew,
  onEdit,
}: {
  b: ScheduleBoard;
  L: Labels;
  focus: Focus;
  mode: ViewMode;
  onNew: (startAt: string) => void;
  onEdit: (l: BoardLesson) => void;
}) {
  // 午前と午後の両方に枠がある週は、午前・午後で表を分ける（それぞれ枠のある曜日だけ）
  const sections = slotSections(b.slots);
  /** 列（週全体の日）。午前・午後で同じ曜日が同じ位置に来るようにそろえる */
  const allDays = sections[0]?.allDays ?? [];
  const needy = needyStudentIds(b);
  const focusStudent = focus?.kind === "student" ? b.students.find((s) => s.id === focus.id) : undefined;
  const focusTeachers = focusStudent ? teachersOfStudent(b, focusStudent.id) : new Set<string>();
  const highlight = (l: BoardLesson) => focusStudent?.id === l.studentId || (focus?.kind === "teacher" && focus.id === l.teacherId);
  /** どの枠とも重ならない時間帯の授業（設定の時間帯の外に入れたもの）。表の下に並べる */
  const outside = b.lessons.filter((l) => !b.slots.some((s) => inSlot(b, l, s.startAt)));

  /** マスの背景（絞り込み中は、使える時間を色で、使えない時間を薄く） */
  const cellTone = (slot: SlotDto, free: ReturnType<typeof freeTeachers>) => {
    if (focus?.kind === "teacher") {
      return free.some((f) => f.teacher.id === focus.id) ? L.color(focus.id).tint : "opacity-40";
    }
    if (focusStudent) {
      const studentFree = freeStudents(b, slot.startAt).some((s) => s.id === focusStudent.id);
      if (!studentFree) return "opacity-40";
      const ok = freeTeachers(b, slot.startAt, undefined, focusStudent.id).some((f) => focusTeachers.has(f.teacher.id));
      return ok ? "bg-emerald-50 shadow-[inset_0_0_0_2px_rgb(52_211_153)]" : "bg-amber-50/60";
    }
    return "";
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] table-fixed border-collapse text-xs">
          <colgroup>
            <col className="w-12" />
            {allDays.map((d) => (
              <col key={d} />
            ))}
          </colgroup>
          {sections.map((sec, si) => (
            <tbody key={sec.key}>
              {sec.label && (
                <tr>
                  <td colSpan={allDays.length + 1} className={`pb-1 ${si > 0 ? "pt-5" : ""}`}>
                    <SectionLabel sec={sec} className="text-sm" />
                  </td>
                </tr>
              )}
              <tr>
                <th />
                {allDays.map((d) => {
                  const { md, wd } = formatDay(d);
                  const active = sec.days.includes(d);
                  const color = !active ? "text-slate-300" : wd === "土" ? "text-sky-700" : wd === "日" ? "text-rose-700" : "text-slate-700";
                  return (
                    <th key={d} className={`border-b border-slate-200 pb-1.5 text-sm font-semibold ${color}`}>
                      {wd} <span className={`text-xs font-normal ${active ? "text-slate-400" : ""}`}>{md}</span>
                    </th>
                  );
                })}
              </tr>
                {sec.rows.map(({ time: t, gapBefore }, ri) => [
                  gapBefore && <GapRow key={`gap-${t}`} cols={allDays.length + 1} className="py-1.5" />,
                  <tr key={t}>
                    <td className="border-b border-slate-100 pr-2 pt-1.5 text-right align-top font-medium text-slate-500">{t}</td>
                    {allDays.map((d) => {
                      const plan = cellPlan(sec, d, ri);
                      if (plan.kind === "covered") return null;
                      if (plan.kind === "empty")
                        return (
                          <td
                            key={d}
                            rowSpan={plan.span}
                            aria-hidden="true"
                            className="border-b border-l border-slate-100 bg-slate-50 text-center align-middle text-[11px] text-slate-300"
                          >
                            {plan.span >= 3 ? "枠なし" : ""}
                          </td>
                        );
                      const slot = plan.slot;
                      const lessons = b.lessons.filter((l) => inSlot(b, l, slot.startAt));
                      const act = lessons.filter(isActive);
                      const free = freeTeachers(b, slot.startAt);
                      const fs = freeStudents(b, slot.startAt);
                      const room = act.length < b.maxParallel;
                      const plus = room && (
                        <button
                          type="button"
                          onClick={() => onNew(slot.startAt)}
                          className="ml-auto rounded px-1.5 text-sm leading-5 text-sky-600 opacity-40 hover:bg-sky-100 group-hover:opacity-100"
                          aria-label={`${d} ${t} にリフレクションを追加`}
                          title="この時間に追加"
                        >
                          ＋
                        </button>
                      );
                      return (
                        <td key={d} className={`group border-b border-l border-slate-100 p-1 align-top ${cellTone(slot, free)}`}>
                          <div className="flex flex-col gap-1">
                            {mode === "lessons" &&
                              lessons.map((l) => (
                                <LessonChip key={l.id} l={l} L={L} time={offSlotTime(b, l)} highlight={highlight(l)} onClick={() => onEdit(l)} />
                              ))}
                            {mode === "lessons" ? (
                              <div className="flex flex-wrap items-center gap-0.5">
                                {free.map((f) => (
                                  <span
                                    key={f.teacher.id}
                                    title={`講師 ${L.full(f.teacher.id)} が空いています${f.preferred ? "（希望）" : ""}${f.filtered ? "（生徒指定あり）" : ""}`}
                                    className={`rounded px-1 py-px text-[10px] font-semibold ring-1 ${L.color(f.teacher.id).chip}`}
                                  >
                                    {L.teacher(f.teacher.id)}
                                    {f.preferred && "◎"}
                                    {f.filtered && "●"}
                                  </span>
                                ))}
                                {fs.length > 0 && (
                                  <span
                                    title={`行ける生徒: ${fs.map((s) => L.full(s.id) + (needy.has(s.id) ? "（希望回数に届いていない）" : "")).join("、")}`}
                                    className={`rounded px-1 py-px text-[10px] font-semibold ${fs.some((s) => needy.has(s.id)) ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-600"}`}
                                  >
                                    生徒{fs.length}
                                  </span>
                                )}
                                {plus}
                              </div>
                            ) : (
                              <>
                                <FreeList b={b} L={L} slot={slot} act={act.length} needy={needy} />
                                <div className="flex">{plus}</div>
                              </>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>,
                ])}
            </tbody>
          ))}
        </table>
      </div>
      {outside.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-xs font-semibold text-slate-500">表の時間帯の外の授業</div>
          <div className="grid gap-1 sm:grid-cols-3 lg:grid-cols-6">
            {outside.map((l) => (
              <LessonChip
                key={l.id}
                l={l}
                L={L}
                time={`${formatDay(dateKeyOf(l.startAt)).md}（${formatDay(dateKeyOf(l.startAt)).wd}）${offSlotTime(b, l)}`}
                highlight={highlight(l)}
                onClick={() => onEdit(l)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const dateKeyOf = (iso: string) => toJst(new Date(iso)).dateKey;

/** 表の中の授業。左の色は講師、枠は「仮」（点線）・「確定」（緑） */
function LessonChip({ l, L, time, highlight, onClick }: { l: BoardLesson; L: Labels; time: string | null; highlight: boolean; onClick: () => void }) {
  const on = isActive(l);
  const frame = !on
    ? "bg-slate-50 text-slate-400 line-through"
    : l.status === "CONFIRMED"
      ? "bg-emerald-50 ring-1 ring-emerald-300 hover:bg-emerald-100"
      : "bg-white outline-1 -outline-offset-1 outline-dashed outline-amber-400 hover:bg-amber-50";
  return (
    <button
      type="button"
      disabled={!on}
      onClick={onClick}
      title={[
        `${time ? `${time} ` : ""}${L.full(l.studentId)} / ${L.full(l.subjectId)} / 講師 ${L.full(l.teacherId)}`,
        ...l.warnings.map((w) => `注意: ${w}`),
      ].join("\n")}
      className={`block w-full rounded-md border-l-4 px-1.5 py-1 text-left ${L.color(l.teacherId).bar} ${frame} ${highlight ? "shadow-md ring-2 ring-sky-500" : ""}`}
    >
      {time && <div className="truncate text-[10px] font-semibold text-sky-700">{time}</div>}
      <div className="truncate font-semibold">
        {l.warnings.length > 0 && <WarnIcon className="mr-0.5 inline align-[-2px] text-amber-600" aria-label="注意" role="img" />}
        {L.student(l.studentId)}
      </div>
      <div className="truncate text-[11px] text-slate-600">
        {L.full(l.subjectId)}・{L.teacher(l.teacherId)}
        {l.kind === "MANUAL" && "（手動）"}
        {l.status === "CANCELLED" && "（取消）"}
        {l.status === "ABSENT" && "（欠席）"}
      </div>
    </button>
  );
}

/** 「空いている人の一覧」のときのマス: 空いている講師と生徒の名前を並べる */
function FreeList({ b, L, slot, act, needy }: { b: ScheduleBoard; L: Labels; slot: SlotDto; act: number; needy: Set<string> }) {
  const free = freeTeachers(b, slot.startAt);
  const fs = freeStudents(b, slot.startAt);
  return (
    <div className="space-y-1">
      {act > 0 && <div className="text-[10px] text-slate-400">授業 {act}コマ</div>}
      <div className="flex flex-wrap gap-0.5">
        {free.length === 0 && <span className="text-[10px] text-slate-300">講師なし</span>}
        {free.map((f) => (
          <span key={f.teacher.id} className={`rounded px-1 py-px text-[10px] font-semibold ring-1 ${L.color(f.teacher.id).chip}`}>
            {L.teacher(f.teacher.id)}
            {f.preferred && "◎"}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-0.5">
        {fs.map((s) => (
          <span
            key={s.id}
            className={`rounded px-1 py-px text-[10px] ${needy.has(s.id) ? "bg-orange-100 font-semibold text-orange-800" : "bg-slate-100 text-slate-600"}`}
          >
            {L.student(s.id)}
          </span>
        ))}
      </div>
    </div>
  );
}
