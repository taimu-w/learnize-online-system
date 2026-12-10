/**
 * 授業の追加・編集の画面（LessonEditPage）の右側: 週の表（選んだ生徒・講師が空いているか）と、選んだ時間に空いている人
 */
import { formatDateTime, formatDay } from "../../../format";
import { Card } from "../../../ui";
import type { LessonDraft, ScheduleBoard } from "../../../../shared/schedule-types";
import { freeStudents, freeTeachers, inSlot, isActive, offSlotTime, slotEndOf, type Labels } from "./helpers";
import { jstHHMM, overlaps } from "../../../../shared/time";
import { GapRow, SectionLabel } from "../../../SlotGrid";
import { cellPlan, slotSections } from "../../../slot-sections";

/** 週の表: 選んだ生徒・講師が空いているかを色で出す */
export function AvailabilityGrid({
  b,
  L,
  d,
  lessonId,
  onPick,
}: {
  b: ScheduleBoard;
  L: Labels;
  d: LessonDraft;
  lessonId?: string;
  onPick: (startAt: string) => void;
}) {
  const sections = slotSections(b.slots);
  const allDays = sections[0]?.allDays ?? [];
  const others = b.lessons.filter((l) => isActive(l) && l.id !== lessonId);

  const stateOf = (startAt: string) => {
    const here = others.filter((l) => inSlot(b, l, startAt));
    const studentBusy = d.studentId && here.some((l) => l.studentId === d.studentId);
    const teacherBusy = d.teacherId && here.some((l) => l.teacherId === d.teacherId);
    const full = here.length >= b.maxParallel;
    const sFree = !!d.studentId && freeStudents(b, startAt, lessonId).some((s) => s.id === d.studentId);
    const tFree = !!d.teacherId && freeTeachers(b, startAt, lessonId, d.studentId || undefined).find((f) => f.teacher.id === d.teacherId);
    if (studentBusy || teacherBusy) return { cls: "bg-slate-200 text-slate-500", text: "授業あり" };
    if (full) return { cls: "bg-slate-100 text-slate-400", text: "満室" };
    if (sFree && tFree) return { cls: "bg-emerald-500 text-white", text: tFree.preferred ? "◎ 両方" : "○ 両方" };
    if (sFree) return { cls: "bg-amber-100 text-amber-800", text: d.teacherId ? "生徒のみ" : "生徒◯" };
    if (tFree) return { cls: `${L.color(d.teacherId).chip} ring-1`, text: "講師のみ" };
    return { cls: "bg-white text-slate-300 ring-1 ring-slate-200", text: "−" };
  };

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] table-fixed border-separate border-spacing-1 text-xs">
          <colgroup>
            <col className="w-11" />
            {allDays.map((dk) => (
              <col key={dk} />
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
                {allDays.map((dk) => {
                  const { md, wd } = formatDay(dk);
                  const active = sec.days.includes(dk);
                  return (
                    <th key={dk} className={`font-semibold ${active ? "text-slate-600" : "text-slate-300"}`}>
                      {wd} <span className={`font-normal ${active ? "text-slate-400" : ""}`}>{md}</span>
                    </th>
                  );
                })}
              </tr>
              {sec.rows.map(({ time: t, gapBefore }, ri) => [
                gapBefore && <GapRow key={`gap-${t}`} cols={allDays.length + 1} />,
                <tr key={t}>
                  <td className="pr-1 text-right text-slate-500">{t}</td>
                  {allDays.map((dk) => {
                    const plan = cellPlan(sec, dk, ri);
                    if (plan.kind === "covered") return null;
                    if (plan.kind === "empty")
                      return (
                        <td
                          key={dk}
                          rowSpan={plan.span}
                          aria-hidden="true"
                          className="rounded-md border border-dashed border-slate-200 bg-slate-50/50 text-center align-middle text-[10px] text-slate-300"
                        >
                          {plan.span >= 3 ? "枠なし" : ""}
                        </td>
                      );
                    const slot = plan.slot;
                    const st = stateOf(slot.startAt);
                    // 選んだ時間帯と重なる枠に印を付ける（自由な時間帯なら複数の枠にまたがることもある）
                    const picked = !!d.startAt && !!d.endAt && overlaps(d.startAt, d.endAt, slot.startAt, slotEndOf(b, slot.startAt));
                    return (
                      <td key={dk}>
                        <button
                          type="button"
                          aria-pressed={picked}
                          aria-label={`${dk} ${t}`}
                          onClick={() => onPick(slot.startAt)}
                          className={`flex h-9 w-full items-center justify-center rounded-md text-[11px] font-semibold ${st.cls} ${picked ? "outline-2 outline-offset-1 outline-sky-600" : "hover:brightness-95"}`}
                        >
                          {st.text}
                        </button>
                      </td>
                    );
                  })}
                </tr>,
              ])}
            </tbody>
          ))}
        </table>
      </div>
      {d.studentId && (
        <p className="mt-2 text-xs text-slate-500">
          <span className="rounded bg-emerald-500 px-1 text-white">○ 両方</span> 生徒も講師も空いている（◎=講師の希望）／
          <span className="rounded bg-amber-100 px-1 text-amber-800">生徒のみ</span> 講師は空いていない／「授業あり」はその生徒か講師に別の授業がある
        </p>
      )}
    </div>
  );
}

/** 選んだ時間に空いている講師・生徒 */
export function WhoIsFree({
  b,
  L,
  startAt,
  endAt,
  lessonId,
  onPickStudent,
}: {
  b: ScheduleBoard;
  L: Labels;
  startAt: string;
  endAt: string;
  lessonId?: string;
  onPickStudent: (id: string) => void;
}) {
  const when = { startAt, endAt };
  const ft = freeTeachers(b, when, lessonId);
  const fs = freeStudents(b, when, lessonId);
  const lessons = b.lessons.filter((l) => isActive(l) && overlaps(l.startAt, l.endAt, startAt, endAt) && l.id !== lessonId);
  const needy = new Set(b.shortfall.map((s) => s.studentId));
  return (
    <Card>
      <h3 className="mb-2 font-bold">
        {formatDateTime(startAt)}〜{jstHHMM(endAt)} の状況
      </h3>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <div className="mb-1 text-xs font-semibold text-slate-500">空いている講師</div>
          {ft.length === 0 ? (
            <p className="text-sm text-slate-400">いません</p>
          ) : (
            <ul className="flex flex-wrap gap-1">
              {ft.map((f) => (
                <li key={f.teacher.id} className={`rounded px-1.5 py-0.5 text-xs font-semibold ring-1 ${L.color(f.teacher.id).chip}`}>
                  {L.full(f.teacher.id)}
                  {f.preferred && " ◎"}
                  {f.filtered && " ●"}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-slate-500">行ける生徒（押すと選びます）</div>
          {fs.length === 0 ? (
            <p className="text-sm text-slate-400">いません</p>
          ) : (
            <ul className="flex flex-wrap gap-1">
              {fs.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => onPickStudent(s.id)}
                    className={`rounded px-1.5 py-0.5 text-xs hover:underline ${needy.has(s.id) ? "bg-orange-100 font-semibold text-orange-800" : "bg-slate-100 text-slate-700"}`}
                    title={needy.has(s.id) ? "希望回数に届いていない生徒" : undefined}
                  >
                    {L.full(s.id)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-slate-500">
            入っている授業（{lessons.length}/{b.maxParallel}部屋）
          </div>
          {lessons.length === 0 ? (
            <p className="text-sm text-slate-400">ありません</p>
          ) : (
            <ul className="space-y-1 text-xs">
              {lessons.map((l) => (
                <li key={l.id} className={`rounded border-l-4 bg-slate-50 px-1.5 py-0.5 ${L.color(l.teacherId).bar}`}>
                  {offSlotTime(b, l) && <span className="mr-1 font-semibold text-sky-700">{offSlotTime(b, l)}</span>}
                  {L.full(l.studentId)}（{L.full(l.subjectId)}）・{L.teacher(l.teacherId)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
