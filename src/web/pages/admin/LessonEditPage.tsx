/**
 * 塾長: 授業の追加・変更・取消（ルールに合うかを先に確かめる）
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { formatDateTime, formatDay, formatWeek } from "../../format";
import { ChevronLeftIcon } from "../../icons";
import { Card, Notice, SmallButton } from "../../ui";
import type { BoardLesson, LessonCheck, LessonDraft, ScheduleBoard } from "../../../shared/schedule-types";
import { freeStudents, freeTeachers, isActive, makeLabels, STUDENT_STATE_LABEL, type Labels } from "./schedule-helpers";

/**
 * 塾長: リフレクション（授業）の追加・編集の画面。
 * 左で生徒・教科・講師を選び、右の週の表で「生徒も講師も空いている時間」を見ながら日時を選ぶ。
 */
export function LessonEditPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const week = params.get("week") ?? undefined;
  const [b, setB] = useState<ScheduleBoard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.admin
      .schedule(week)
      .then(setB)
      .catch((e) => setError(e.message));
  }, [week]);

  if (!b) return error ? <Notice kind="error">{error}</Notice> : <p className="text-slate-500">読み込み中…</p>;
  const lesson = id ? b.lessons.find((l) => l.id === id) : undefined;
  if (id && !lesson) return <Missing week={b.weekStart} text="このリフレクションは見つかりません（消されたか、別の週の授業です）。" />;
  if (lesson && !isActive(lesson)) return <Missing week={b.weekStart} text="欠席・取消のリフレクションは直せません。" />;
  return (
    <Editor
      key={id ?? "new"}
      b={b}
      lesson={lesson}
      initial={{
        weekStart: b.weekStart,
        startAt: lesson?.startAt ?? (b.slots.some((s) => s.startAt === params.get("startAt")) ? params.get("startAt")! : ""),
        studentId: lesson?.studentId ?? params.get("student") ?? "",
        subjectId: lesson?.subjectId ?? "",
        teacherId: lesson?.teacherId ?? "",
      }}
    />
  );
}

function Missing({ week, text }: { week: string; text: string }) {
  return (
    <div className="space-y-3">
      <BackLink week={week} />
      <Notice kind="error">{text}</Notice>
    </div>
  );
}

function BackLink({ week }: { week: string }) {
  return (
    <Link to={`/admin/schedule?week=${week}`} className="inline-flex items-center gap-1 text-sm font-semibold text-sky-700 hover:underline">
      <ChevronLeftIcon /> 日程調整に戻る
    </Link>
  );
}

/** 生徒の教科・講師を、担当の設定に合わせて選び直す（担当が1人なら自動で選ぶ） */
function normalize(b: ScheduleBoard, prev: LessonDraft, patch: Partial<LessonDraft>): LessonDraft {
  const next = { ...prev, ...patch };
  const subs = b.subjects.filter((s) => b.assignments.some((a) => a.studentId === next.studentId && a.subjectId === s.id));
  if (!subs.some((s) => s.id === next.subjectId)) next.subjectId = subs.length === 1 ? subs[0]!.id : (subs[0]?.id ?? "");
  const ts = b.assignments.filter((a) => a.studentId === next.studentId && a.subjectId === next.subjectId).map((a) => a.teacherId);
  if (!ts.includes(next.teacherId)) next.teacherId = ts.length === 1 ? ts[0]! : "";
  return next;
}

function Editor({ b, lesson, initial }: { b: ScheduleBoard; lesson?: BoardLesson; initial: LessonDraft }) {
  const navigate = useNavigate();
  const L = useMemo(() => makeLabels(b), [b]);
  const [d, setD] = useState<LessonDraft>(() => (initial.studentId && !lesson ? normalize(b, initial, {}) : initial));
  const [check, setCheck] = useState<LessonCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const confirmed = lesson?.status === "CONFIRMED";
  const set = (patch: Partial<LessonDraft>) => setD((prev) => normalize(b, prev, patch));

  const subjects = b.subjects.filter((s) => b.assignments.some((a) => a.studentId === d.studentId && a.subjectId === s.id));
  const teachers = b.teachers.filter((t) => b.assignments.some((a) => a.studentId === d.studentId && a.subjectId === d.subjectId && a.teacherId === t.id));
  const complete = !!(d.startAt && d.studentId && d.subjectId && d.teacherId);
  const student = b.students.find((s) => s.id === d.studentId);

  useEffect(() => {
    setCheck(null);
    setError(null);
    if (!complete) return;
    let stale = false;
    api.admin
      .checkLesson(d, lesson?.id)
      .then((c) => !stale && setCheck(c))
      .catch((e) => !stale && setError(e.message));
    return () => {
      stale = true;
    };
  }, [d, complete, lesson?.id]);

  const back = (flash: string) => navigate(`/admin/schedule?week=${b.weekStart}`, { state: { flash } });
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = lesson ? await api.admin.updateLesson(lesson.id, d) : await api.admin.createLesson(d);
      const what = `${formatDateTime(d.startAt)} ${L.full(d.studentId)}（${L.full(d.subjectId)}）`;
      back(`${lesson ? "直しました" : "追加しました"}: ${what}${r.warnings.length ? `\n注意: ${r.warnings.join("、")}` : ""}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!lesson) return;
    if (!confirm(confirmed ? "このリフレクションを取り消しますか？（記録は「取消」として残ります）" : "このリフレクションを消しますか？")) return;
    try {
      await api.admin.deleteLesson(lesson.id);
      back(confirmed ? "取り消しました" : "消しました");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const select = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <BackLink week={b.weekStart} />
        <span className="text-sm text-slate-500">{formatWeek(b.weekStart)}</span>
        {lesson && (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${confirmed ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
            {confirmed ? "確定" : "仮"}
            {lesson.kind === "MANUAL" && "・手動追加"}
          </span>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Card>
          <div className="space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">① 生徒</span>
              <select className={select} value={d.studentId} onChange={(e) => set({ studentId: e.target.value })}>
                <option value="">選んでください</option>
                {b.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {L.full(s.id)}
                    {s.state !== "SUBMITTED" ? `（${STUDENT_STATE_LABEL[s.state]}）` : ""}
                  </option>
                ))}
              </select>
              {student?.state === "SUBMITTED" && (
                <span className="mt-1 block text-xs text-slate-500">
                  希望回数: {student.requests.map((r) => `${L.full(r.subjectId)} ${r.count}回`).join("、") || "なし"}
                </span>
              )}
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">② 教科</span>
              <select className={select} value={d.subjectId} onChange={(e) => set({ subjectId: e.target.value })} disabled={!d.studentId}>
                <option value="">{d.studentId && subjects.length === 0 ? "担当講師が設定された教科がありません" : "選んでください"}</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.autoSchedule ? "" : "（手動の教科）"}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">③ 講師（担当講師から選ぶ）</span>
              <select className={select} value={d.teacherId} onChange={(e) => set({ teacherId: e.target.value })} disabled={!d.subjectId}>
                <option value="">選んでください</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {L.full(t.id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">④ 日時（右の表からも選べます）</span>
              <select className={select} value={d.startAt} onChange={(e) => set({ startAt: e.target.value })}>
                <option value="">選んでください</option>
                {b.slots.map((s) => (
                  <option key={s.startAt} value={s.startAt}>
                    {formatDateTime(s.startAt)}
                  </option>
                ))}
              </select>
            </label>

            {check && check.errors.length > 0 && (
              <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                <div className="font-semibold">保存できません</div>
                <ul className="ml-4 list-disc">
                  {check.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
            {check && check.warnings.length > 0 && (
              <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                <div className="font-semibold">注意（保存はできます）</div>
                <ul className="ml-4 list-disc">
                  {check.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            {check && check.errors.length === 0 && check.warnings.length === 0 && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">問題ありません。保存できます。</p>
            )}
            <Notice kind="error">{error}</Notice>

            <div className="flex gap-2 border-t border-slate-100 pt-4">
              <SmallButton disabled={!complete || !check || check.errors.length > 0 || saving} onClick={save}>
                {lesson ? "保存する" : "追加する"}
              </SmallButton>
              <SmallButton variant="secondary" onClick={() => navigate(`/admin/schedule?week=${b.weekStart}`)}>
                やめる
              </SmallButton>
              {lesson && (
                <SmallButton variant="danger" className="ml-auto" onClick={remove}>
                  {confirmed ? "取消にする" : "消す"}
                </SmallButton>
              )}
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <h3 className="mb-1 font-bold">空いている時間</h3>
            <p className="mb-3 text-xs text-slate-500">
              {d.studentId
                ? "マスを押すと、その時間を選びます。"
                : "生徒を選ぶと、その生徒と担当講師が空いている時間が色で出ます。"}
            </p>
            <AvailabilityGrid b={b} L={L} d={d} lessonId={lesson?.id} onPick={(startAt) => set({ startAt })} />
          </Card>
          {d.startAt && <WhoIsFree b={b} L={L} startAt={d.startAt} lessonId={lesson?.id} onPickStudent={(studentId) => set({ studentId })} />}
        </div>
      </div>
    </div>
  );
}

/** 週の表: 選んだ生徒・講師が空いているかを色で出す */
function AvailabilityGrid({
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
  const days = [...new Set(b.slots.map((s) => s.dateKey))];
  const times = [...new Set(b.slots.map((s) => s.time))].sort();
  const byKey = new Map(b.slots.map((s) => [`${s.dateKey} ${s.time}`, s]));
  const others = b.lessons.filter((l) => isActive(l) && l.id !== lessonId);

  const stateOf = (startAt: string) => {
    const studentBusy = d.studentId && others.some((l) => l.startAt === startAt && l.studentId === d.studentId);
    const teacherBusy = d.teacherId && others.some((l) => l.startAt === startAt && l.teacherId === d.teacherId);
    const full = others.filter((l) => l.startAt === startAt).length >= b.maxParallel;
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
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] table-fixed border-separate border-spacing-1 text-xs">
        <thead>
          <tr>
            <th className="w-11" />
            {days.map((dk) => {
              const { md, wd } = formatDay(dk);
              return (
                <th key={dk} className="font-semibold text-slate-600">
                  {wd} <span className="font-normal text-slate-400">{md}</span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {times.map((t) => (
            <tr key={t}>
              <td className="pr-1 text-right text-slate-500">{t}</td>
              {days.map((dk) => {
                const slot = byKey.get(`${dk} ${t}`);
                if (!slot) return <td key={dk} />;
                const st = stateOf(slot.startAt);
                const picked = d.startAt === slot.startAt;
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
            </tr>
          ))}
        </tbody>
      </table>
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
function WhoIsFree({
  b,
  L,
  startAt,
  lessonId,
  onPickStudent,
}: {
  b: ScheduleBoard;
  L: Labels;
  startAt: string;
  lessonId?: string;
  onPickStudent: (id: string) => void;
}) {
  const ft = freeTeachers(b, startAt, lessonId);
  const fs = freeStudents(b, startAt, lessonId);
  const lessons = b.lessons.filter((l) => isActive(l) && l.startAt === startAt && l.id !== lessonId);
  const needy = new Set(b.shortfall.map((s) => s.studentId));
  return (
    <Card>
      <h3 className="mb-2 font-bold">{formatDateTime(startAt)} の状況</h3>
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
