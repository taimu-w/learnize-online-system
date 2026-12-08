/**
 * 塾長: 週の予定表（日程調整）。自動調整・授業の追加と変更・確定。補助の関数は schedule-helpers.ts
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { formatDay, formatWeek } from "../../format";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "../../icons";
import { Card, Notice, SmallButton, useFlash } from "../../ui";
import type { BoardLesson, ScheduleBoard } from "../../../shared/schedule-types";
import type { SlotDto } from "../../../shared/submission-types";
import { addDays } from "../../../shared/time";
import {
  freeStudents,
  freeTeachers,
  isActive,
  makeLabels,
  needyStudentIds,
  STUDENT_STATE_LABEL,
  teachersOfStudent,
  WEEK_STATUS_LABEL,
  type Labels,
} from "./schedule-helpers";

/** 表で「空き」を見るときの絞り込み（講師1人 か 生徒1人） */
type Focus = { kind: "teacher" | "student"; id: string } | null;
type ViewMode = "lessons" | "free";

/** 塾長: 自動調整 → 修正 → 確定 */
export function SchedulePage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const week = params.get("week") ?? undefined;
  const flash = useFlash();
  const [b, setB] = useState<ScheduleBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(flash);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState<Focus>(null);
  const [mode, setMode] = useState<ViewMode>("lessons");

  const load = useCallback(() => {
    setError(null);
    api.admin
      .schedule(week)
      .then(setB)
      .catch((e) => setError(e.message));
  }, [week]);
  useEffect(load, [load]);

  const L = useMemo(() => (b ? makeLabels(b) : null), [b]);
  if (!b || !L) return error ? <Notice kind="error">{error}</Notice> : <p className="text-slate-500">読み込み中…</p>;

  const confirmed = b.status === "CONFIRMED";
  const activeLessons = b.lessons.filter(isActive);
  const goWeek = (w: string) => {
    setInfo(null);
    setFocus(null);
    setParams({ week: w });
  };

  const run = async () => {
    const msg =
      activeLessons.length > 0
        ? "自動調整をやり直しますか？\n\n「仮」のリフレクションは作り直します（手で直した分も消えます）。手動追加の授業は残ります。"
        : "自動調整をしますか？";
    if (!confirm(msg)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.admin.runSchedule(b.weekStart);
      setInfo(`自動調整しました（${r.created}コマ）。内容を確かめて、必要なら直してから「確定する」を押してください。`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const confirmAll = async () => {
    if (!confirm(`${formatWeek(b.weekStart)}を確定しますか？\n\n確定後は講師・生徒の提出の変更が反映されなくなり、塾長だけが授業を変更できます。`)) return;
    setBusy(true);
    try {
      const r = await api.admin.confirmSchedule(b.weekStart);
      setInfo(`確定しました（${r.confirmed}コマ）。生徒・講師に確定のメールを送ります（「通知の記録」で確認できます）。`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openNew = (startAt?: string) => {
    const q = new URLSearchParams({ week: b.weekStart });
    if (startAt) q.set("startAt", startAt);
    if (focus?.kind === "student") q.set("student", focus.id);
    navigate(`/admin/schedule/new?${q}`);
  };
  const openEdit = (l: BoardLesson) => navigate(`/admin/schedule/lessons/${l.id}?week=${b.weekStart}`);

  const unmet = b.unmet;
  const shortfall = b.shortfall.filter((s) => s.assigned > 0);
  const excluded = b.students.filter((s) => s.state !== "SUBMITTED");
  const notSubmitted = excluded.filter((s) => s.state === "NOT_SUBMITTED");
  const unusedTeachers = b.teachers.filter((t) => !t.submitted || t.offByAdmin);
  const messages = [
    ...b.teachers.filter((t) => t.messageToAdmin).map((t) => ({ who: `講師 ${L.full(t.id)}`, body: t.messageToAdmin })),
    ...b.students.filter((s) => s.messageToAdmin).map((s) => ({ who: `生徒 ${L.full(s.id)}`, body: s.messageToAdmin })),
  ];

  return (
    <div className="space-y-4">
      {/* 週の切り替えと、主な操作 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          <button type="button" className="rounded-l-lg p-2 text-lg hover:bg-slate-50" aria-label="前の週" onClick={() => goWeek(addDays(b.weekStart, -7))}>
            <ChevronLeftIcon />
          </button>
          <span className="px-2 text-sm font-semibold">{formatWeek(b.weekStart)}</span>
          <button type="button" className="rounded-r-lg p-2 text-lg hover:bg-slate-50" aria-label="次の週" onClick={() => goWeek(addDays(b.weekStart, 7))}>
            <ChevronRightIcon />
          </button>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            confirmed ? "bg-emerald-100 text-emerald-800" : b.status === "AUTO_SCHEDULED" ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-700"
          }`}
        >
          {WEEK_STATUS_LABEL[b.status]}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <SmallButton variant="secondary" onClick={() => openNew()} className="flex items-center gap-1">
            <PlusIcon /> リフレクションを追加
          </SmallButton>
          <SmallButton variant="secondary" disabled={busy || confirmed} onClick={run}>
            {busy ? "計算中…" : activeLessons.length > 0 ? "自動調整をやり直す" : "自動調整する"}
          </SmallButton>
          <SmallButton disabled={busy || confirmed || activeLessons.length === 0} onClick={confirmAll}>
            確定する
          </SmallButton>
        </div>
      </div>
      <Notice kind="error">{error}</Notice>
      <Notice kind="success">{info}</Notice>

      {/* ひと目でわかる数字 */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="授業" value={`${activeLessons.length}コマ`} sub={`仮 ${activeLessons.filter((l) => l.status === "TENTATIVE").length}・確定 ${activeLessons.filter((l) => l.status === "CONFIRMED").length}`} />
        <Stat label="1回も取れなかった" value={`${unmet.length}件`} tone={unmet.length ? "red" : undefined} />
        <Stat label="希望回数に届かない" value={`${shortfall.length}件`} tone={shortfall.length ? "amber" : undefined} />
        <Stat label="未提出の生徒" value={`${notSubmitted.length}人`} tone={notSubmitted.length ? "amber" : undefined} />
        <Stat label="シフトを使わない講師" value={`${unusedTeachers.length}人`} />
        <Stat label="塾長へのメッセージ" value={`${messages.length}件`} tone={messages.length ? "sky" : undefined} />
      </div>

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <BoardControls b={b} L={L} focus={focus} setFocus={setFocus} mode={mode} setMode={setMode} />
          <Board b={b} L={L} focus={focus} mode={mode} onNew={openNew} onEdit={openEdit} />
        </Card>

        <div className="grid content-start gap-4 md:grid-cols-3 2xl:grid-cols-1">
          <SideCard title="要確認">
            {unmet.length === 0 && shortfall.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-1 text-sm">
                {unmet.map((u) => (
                  <li key={u.studentId + u.subjectId}>
                    <button type="button" className="text-left hover:underline" onClick={() => setFocus({ kind: "student", id: u.studentId })}>
                      <span className="mr-1 rounded bg-red-100 px-1 text-xs font-semibold text-red-700">0回</span>
                      {L.full(u.studentId)}（{L.full(u.subjectId)}）
                    </button>
                  </li>
                ))}
                {shortfall.map((s) => (
                  <li key={s.studentId + s.subjectId}>
                    <button type="button" className="text-left hover:underline" onClick={() => setFocus({ kind: "student", id: s.studentId })}>
                      <span className="mr-1 rounded bg-amber-100 px-1 text-xs font-semibold text-amber-800">
                        {s.assigned}/{s.requested}
                      </span>
                      {L.full(s.studentId)}（{L.full(s.subjectId)}）
                    </button>
                  </li>
                ))}
                <li className="pt-1 text-xs text-slate-500">名前を押すと、その生徒の空き時間を表に出します</li>
              </ul>
            )}
          </SideCard>
          <SideCard title="自動調整の対象外">
            {excluded.length === 0 && unusedTeachers.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-1 text-sm">
                {excluded.map((s) => (
                  <li key={s.id}>
                    生徒 {L.full(s.id)} — <span className={s.state === "NOT_SUBMITTED" ? "text-amber-700" : "text-slate-500"}>{STUDENT_STATE_LABEL[s.state]}</span>
                  </li>
                ))}
                {unusedTeachers.map((t) => (
                  <li key={t.id}>
                    講師 {L.full(t.id)} — <span className="text-slate-500">{t.offByAdmin ? "今週休み（塾長）" : "未提出"}</span>
                  </li>
                ))}
              </ul>
            )}
          </SideCard>
          <SideCard title="塾長へのメッセージ">
            {messages.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-2 text-sm">
                {messages.map((m, i) => (
                  <li key={i} className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <div className="text-xs text-slate-500">{m.who}</div>
                    <div className="whitespace-pre-wrap">{m.body}</div>
                  </li>
                ))}
              </ul>
            )}
          </SideCard>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "red" | "amber" | "sky" }) {
  const color = tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : tone === "sky" ? "text-sky-700" : "text-slate-800";
  return (
    <div className="rounded-xl bg-white px-3 py-2 shadow-sm ring-1 ring-slate-200">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-lg font-bold ${color}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function SideCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <h3 className="mb-2 text-sm font-bold">{title}</h3>
      {children}
    </div>
  );
}
const Empty = () => <p className="text-sm text-slate-400">ありません</p>;

/** 表の上の切り替え: 表示のしかた・講師や生徒で空きを絞り込む */
function BoardControls({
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

function Board({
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
  const days = [...new Set(b.slots.map((s) => s.dateKey))];
  const times = [...new Set(b.slots.map((s) => s.time))].sort();
  const byKey = new Map(b.slots.map((s) => [`${s.dateKey} ${s.time}`, s]));
  const needy = needyStudentIds(b);
  const focusStudent = focus?.kind === "student" ? b.students.find((s) => s.id === focus.id) : undefined;
  const focusTeachers = focusStudent ? teachersOfStudent(b, focusStudent.id) : new Set<string>();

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
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] table-fixed border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-white">
          <tr>
            <th className="w-12" />
            {days.map((d) => {
              const { md, wd } = formatDay(d);
              return (
                <th key={d} className={`border-b border-slate-200 pb-1.5 text-sm font-semibold ${wd === "土" ? "text-sky-700" : wd === "日" ? "text-rose-700" : "text-slate-700"}`}>
                  {wd} <span className="text-xs font-normal text-slate-400">{md}</span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {times.map((t) => (
            <tr key={t}>
              <td className="border-b border-slate-100 pr-2 pt-1.5 text-right align-top font-medium text-slate-500">{t}</td>
              {days.map((d) => {
                const slot = byKey.get(`${d} ${t}`);
                if (!slot) return <td key={d} className="border-b border-l border-slate-100 bg-slate-50" />;
                const lessons = b.lessons.filter((l) => l.startAt === slot.startAt);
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
                          <LessonChip key={l.id} l={l} L={L} highlight={focusStudent?.id === l.studentId || (focus?.kind === "teacher" && focus.id === l.teacherId)} onClick={() => onEdit(l)} />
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
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 表の中の授業。左の色は講師、枠は「仮」（点線）・「確定」（緑） */
function LessonChip({ l, L, highlight, onClick }: { l: BoardLesson; L: Labels; highlight: boolean; onClick: () => void }) {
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
      title={[`${L.full(l.studentId)} / ${L.full(l.subjectId)} / 講師 ${L.full(l.teacherId)}`, ...l.warnings.map((w) => `⚠ ${w}`)].join("\n")}
      className={`block w-full rounded-md border-l-4 px-1.5 py-1 text-left ${L.color(l.teacherId).bar} ${frame} ${highlight ? "shadow-md ring-2 ring-sky-500" : ""}`}
    >
      <div className="truncate font-semibold">
        {l.warnings.length > 0 && <span className="text-amber-600">⚠ </span>}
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
