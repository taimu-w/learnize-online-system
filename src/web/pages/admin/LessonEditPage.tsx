/**
 * 管理者: 授業の追加・変更・取消（ルールに合うかを先に確かめる）。週の表と空いている人は schedule/AvailabilityGrid.tsx
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { formatDateTime, formatDay, formatWeek } from "../../format";
import { ChevronLeftIcon } from "../../icons";
import { Card, Notice, SmallButton } from "../../ui";
import type { BoardLesson, LessonCheck, LessonDraft, ScheduleBoard } from "../../../shared/schedule-types";
import { addDays, jstDateTime, jstHHMM, MINUTE_MS, parseHHMM, toJst } from "../../../shared/time";
import { isActive, makeLabels, slotEndOf, STUDENT_STATE_LABEL } from "./schedule/helpers";
import { AvailabilityGrid, WhoIsFree } from "./schedule/AvailabilityGrid";

/**
 * 管理者: リフレクション（授業）の追加・編集の画面。
 * 左で生徒・教科・講師を選び、右の週の表で「生徒も講師も空いている時間」を見ながら日時を選ぶ。
 * 時間帯は枠にとらわれず、日付・始まり・終わりを自由に決められる（表のマスを押すと、その枠の時刻が入る）。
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
  const slotStart = b.slots.some((s) => s.startAt === params.get("startAt")) ? params.get("startAt")! : "";
  return (
    <Editor
      key={id ?? "new"}
      b={b}
      lesson={lesson}
      initial={{
        weekStart: b.weekStart,
        startAt: lesson?.startAt ?? slotStart,
        endAt: lesson?.endAt ?? (slotStart && slotEndOf(b, slotStart)),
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
  // 日付・始まり・終わりの入力（そろったら startAt・endAt にする）
  const [t, setT] = useState<TimeFields>(() => fieldsOf(initial.startAt, initial.endAt));
  const setTime = (patch: Partial<TimeFields>) => {
    const next = { ...t, ...patch };
    setT(next);
    set(isoOf(next));
  };
  /** 表のマスを押した: その枠の日付・始まりにする。長さは今の長さのまま（まだ決めていなければ1枠分） */
  const pickSlot = (startAt: string) => {
    const length = d.startAt && d.endAt ? Date.parse(d.endAt) - Date.parse(d.startAt) : b.slotMinutes * MINUTE_MS;
    setTime(fieldsOf(startAt, new Date(Date.parse(startAt) + length).toISOString()));
  };
  const minutes = d.startAt && d.endAt ? Math.round((Date.parse(d.endAt) - Date.parse(d.startAt)) / MINUTE_MS) : null;

  const subjects = b.subjects.filter((s) => b.assignments.some((a) => a.studentId === d.studentId && a.subjectId === s.id));
  const teachers = b.teachers.filter((t) => b.assignments.some((a) => a.studentId === d.studentId && a.subjectId === d.subjectId && a.teacherId === t.id));
  const complete = !!(d.startAt && d.endAt && d.studentId && d.subjectId && d.teacherId);
  const student = b.students.find((s) => s.id === d.studentId);
  /** 生徒×教科で、今入っている回数（この授業は数えない） */
  const assigned = (studentId: string, subjectId: string) =>
    b.lessons.filter((l) => isActive(l) && l.id !== lesson?.id && l.studentId === studentId && l.subjectId === subjectId).length;
  /** 希望回数に足りない回数の合計 */
  const missing = (s: (typeof b.students)[number]) =>
    s.state === "SUBMITTED" ? s.requests.reduce((n, r) => n + Math.max(0, r.count - assigned(s.id, r.subjectId)), 0) : 0;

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
      const what = `${formatDateTime(d.startAt)}〜${jstHHMM(d.endAt)} ${L.full(d.studentId)}（${L.full(d.subjectId)}）`;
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

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Card>
          <div className="space-y-4">
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">① 生徒</span>
              <select className={select} value={d.studentId} onChange={(e) => set({ studentId: e.target.value })}>
                <option value="">選んでください</option>
                {b.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {L.full(s.id)}
                    {s.state !== "SUBMITTED" ? `（${STUDENT_STATE_LABEL[s.state]}）` : missing(s) > 0 ? `（希望まであと${missing(s)}回）` : ""}
                  </option>
                ))}
              </select>
              {student?.state === "SUBMITTED" && (
                <span className="mt-1 block text-xs text-slate-500">
                  希望回数（入っている回数）: {student.requests.map((r) => `${L.full(r.subjectId)} ${r.count}回（${assigned(student.id, r.subjectId)}回）`).join("、") || "なし"}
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
            <fieldset className="text-sm">
              <legend className="mb-1 font-semibold">④ 日時（右の表からも選べます）</legend>
              <select className={select} value={t.date} onChange={(e) => setTime({ date: e.target.value })} aria-label="日付">
                <option value="">日付を選んでください</option>
                {[0, 1, 2, 3, 4, 5, 6].map((i) => {
                  const dk = addDays(b.weekStart, i);
                  const { md, wd } = formatDay(dk);
                  return (
                    <option key={dk} value={dk}>
                      {md}（{wd}）
                    </option>
                  );
                })}
              </select>
              <div className="mt-2 flex items-center gap-2">
                <input type="time" step={300} className={select} value={t.start} onChange={(e) => setTime({ start: e.target.value })} aria-label="始まり" />
                <span className="text-slate-500">〜</span>
                <input type="time" step={300} className={select} value={t.end} onChange={(e) => setTime({ end: e.target.value })} aria-label="終わり" />
              </div>
              <span className="mt-1 block text-xs text-slate-500">
                枠の時間にとらわれず、自由に決められます。
                {minutes !== null && minutes > 0 && `長さ: ${minutes}分`}
                {minutes !== null && minutes > 0 && minutes !== b.slotMinutes && `（1枠は${b.slotMinutes}分）`}
              </span>
            </fieldset>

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
            <AvailabilityGrid b={b} L={L} d={d} lessonId={lesson?.id} onPick={pickSlot} />
          </Card>
          {d.startAt && d.endAt && d.endAt > d.startAt && (
            <WhoIsFree b={b} L={L} startAt={d.startAt} endAt={d.endAt} lessonId={lesson?.id} onPickStudent={(studentId) => set({ studentId })} />
          )}
        </div>
      </div>
    </div>
  );
}

/** 日時の入力欄（日付キー・"HH:mm"） */
interface TimeFields {
  date: string;
  start: string;
  end: string;
}

function fieldsOf(startAt: string, endAt: string): TimeFields {
  if (!startAt) return { date: "", start: "", end: "" };
  return { date: toJst(new Date(startAt)).dateKey, start: jstHHMM(startAt), end: endAt ? jstHHMM(endAt) : "" };
}

/** 入力がそろっていれば開始・終わりの ISO に（そろっていなければ空） */
function isoOf(t: TimeFields): { startAt: string; endAt: string } {
  if (!t.date || parseHHMM(t.start) === null || parseHHMM(t.end) === null) return { startAt: "", endAt: "" };
  return { startAt: jstDateTime(t.date, t.start).toISOString(), endAt: jstDateTime(t.date, t.end).toISOString() };
}
