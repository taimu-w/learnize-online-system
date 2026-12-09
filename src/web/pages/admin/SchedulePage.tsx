import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { formatDateTime, formatDay, formatWeek } from "../../format";
import { Card, Notice, SmallButton } from "../../ui";
import type { BoardLesson, LessonCheck, LessonDraft, ScheduleBoard } from "../../../shared/schedule-types";
import type { SlotDto } from "../../../shared/submission-types";
import { addDays } from "../../../shared/time";

const STATUS_LABEL = { OPEN: "受付中（まだ自動調整していません）", AUTO_SCHEDULED: "仮（自動調整済み・未確定）", CONFIRMED: "確定済み" } as const;
const STATE_LABEL = { SUBMITTED: "提出済み", OFF: "今週は休み（本人）", OFF_BY_ADMIN: "今週休み（管理者）", NOT_SUBMITTED: "未提出" } as const;
const active = (l: BoardLesson) => l.status === "TENTATIVE" || l.status === "CONFIRMED";

type Editing = { lesson?: BoardLesson; draft: LessonDraft };

/** 塾長: 自動調整 → 修正 → 確定 */
export function SchedulePage() {
  const [b, setB] = useState<ScheduleBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);

  const load = useCallback((week?: string) => {
    setError(null);
    api.admin.schedule(week).then(setB).catch((e) => setError(e.message));
  }, []);
  useEffect(() => load(), [load]);

  const names = useMemo(() => {
    const m = new Map<string, string>();
    b?.students.forEach((s) => m.set(s.id, `${s.loginCode} ${s.name}`));
    b?.teachers.forEach((t) => m.set(t.id, `${t.loginCode} ${t.name}`));
    b?.subjects.forEach((s) => m.set(s.id, s.name));
    return m;
  }, [b]);

  if (!b) return error ? <Notice kind="error">{error}</Notice> : null;
  const n = (id: string) => names.get(id) ?? "?";
  const confirmed = b.status === "CONFIRMED";
  const activeCount = b.lessons.filter(active).length;

  const run = async () => {
    const msg =
      activeCount > 0
        ? "自動調整をやり直しますか？\n\n「仮」のリフレクションは作り直します（手で直した分も消えます）。手動追加の授業は残ります。"
        : "自動調整をしますか？";
    if (!confirm(msg)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.admin.runSchedule(b.weekStart);
      setInfo(`自動調整しました（${r.created}コマ）。内容を確かめて、必要なら直してから「確定する」を押してください。`);
      load(b.weekStart);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const confirmAll = async () => {
    if (!confirm(`${formatWeek(b.weekStart)}を確定しますか？\n\n確定後は講師・生徒の提出の変更が反映されなくなり、管理者だけが授業を変更できます。`)) return;
    setBusy(true);
    try {
      const r = await api.admin.confirmSchedule(b.weekStart);
      setInfo(`確定しました（${r.confirmed}コマ）。生徒・講師に確定のメールを送ります（「通知の記録」タブで確認できます）。`);
      load(b.weekStart);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const openNew = (slot: SlotDto) =>
    setEditing({ draft: { weekStart: b.weekStart, startAt: slot.startAt, studentId: "", subjectId: "", teacherId: "" } });
  const openEdit = (l: BoardLesson) =>
    setEditing({ lesson: l, draft: { weekStart: b.weekStart, startAt: l.startAt, studentId: l.studentId, subjectId: l.subjectId, teacherId: l.teacherId } });

  const offered = (slot: SlotDto) =>
    b.teachers
      .filter((t) => !t.offByAdmin)
      .flatMap((t) => {
        const s = t.slots.find((x) => x.startAt === slot.startAt);
        return s ? [`${t.loginCode}${s.preferred ? "◎" : ""}`] : [];
      });

  const excluded = b.students.filter((s) => s.state !== "SUBMITTED");
  const messages = [
    ...b.teachers.filter((t) => t.messageToAdmin).map((t) => ({ who: `講師 ${t.loginCode} ${t.name}`, body: t.messageToAdmin })),
    ...b.students.filter((s) => s.messageToAdmin).map((s) => ({ who: `生徒 ${s.loginCode} ${s.name}`, body: s.messageToAdmin })),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SmallButton variant="secondary" onClick={() => load(addDays(b.weekStart, -7))}>
          ← 前の週
        </SmallButton>
        <span className="font-medium">{formatWeek(b.weekStart)}</span>
        <SmallButton variant="secondary" onClick={() => load(addDays(b.weekStart, 7))}>
          次の週 →
        </SmallButton>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            confirmed ? "bg-emerald-100 text-emerald-800" : b.status === "AUTO_SCHEDULED" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"
          }`}
        >
          {STATUS_LABEL[b.status]}
        </span>
        <div className="ml-auto flex gap-2">
          <SmallButton variant="secondary" disabled={busy || confirmed} onClick={run}>
            {busy ? "計算中…" : activeCount > 0 ? "自動調整をやり直す" : "自動調整する"}
          </SmallButton>
          <SmallButton disabled={busy || confirmed || activeCount === 0} onClick={confirmAll}>
            確定する
          </SmallButton>
        </div>
      </div>
      <Notice kind="error">{error}</Notice>
      <Notice>{info}</Notice>

      {(b.unmet.length > 0 || b.shortfall.length > 0) && (
        <Card>
          {b.unmet.length > 0 && (
            <div className="mb-2">
              <h3 className="font-bold text-red-700">1回も取れなかった生徒</h3>
              <ul className="ml-5 list-disc text-sm">
                {b.unmet.map((u) => (
                  <li key={u.studentId + u.subjectId}>
                    {n(u.studentId)}（{n(u.subjectId)}）
                  </li>
                ))}
              </ul>
            </div>
          )}
          {b.shortfall.filter((s) => s.assigned > 0).length > 0 && (
            <div>
              <h3 className="font-bold text-amber-700">希望回数に届かない生徒</h3>
              <ul className="ml-5 list-disc text-sm">
                {b.shortfall
                  .filter((s) => s.assigned > 0)
                  .map((s) => (
                    <li key={s.studentId + s.subjectId}>
                      {n(s.studentId)}（{n(s.subjectId)} 希望{s.requested}回 → {s.assigned}回）
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      <Card>
        <p className="mb-2 text-xs text-slate-500">
          マスの授業を押すと直せます。「＋」で授業を追加します。灰色の小さな数字はその時間にシフトを出した講師（◎=講師の希望）。⚠ は注意（押すと内容が見えます）。
        </p>
        <Board b={b} n={n} offered={offered} onNew={openNew} onEdit={openEdit} />
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <h3 className="mb-2 font-bold">自動調整の対象外の生徒</h3>
          {excluded.length === 0 ? (
            <p className="text-sm text-slate-500">いません</p>
          ) : (
            <ul className="text-sm">
              {excluded.map((s) => (
                <li key={s.id}>
                  {s.loginCode} {s.name} — <span className={s.state === "NOT_SUBMITTED" ? "text-amber-700" : "text-slate-500"}>{STATE_LABEL[s.state]}</span>
                </li>
              ))}
            </ul>
          )}
          {b.teachers.some((t) => !t.submitted || t.offByAdmin) && (
            <>
              <h3 className="mb-1 mt-3 font-bold">シフトを使わない講師</h3>
              <ul className="text-sm">
                {b.teachers
                  .filter((t) => !t.submitted || t.offByAdmin)
                  .map((t) => (
                    <li key={t.id}>
                      {t.loginCode} {t.name} — <span className="text-slate-500">{t.offByAdmin ? "今週休み（管理者）" : "未提出"}</span>
                    </li>
                  ))}
              </ul>
            </>
          )}
        </Card>
        <Card>
          <h3 className="mb-2 font-bold">管理者へのメッセージ</h3>
          {messages.length === 0 ? (
            <p className="text-sm text-slate-500">ありません</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {messages.map((m, i) => (
                <li key={i}>
                  <div className="text-xs text-slate-500">{m.who}</div>
                  <div className="whitespace-pre-wrap">{m.body}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {editing && (
        <LessonEditor
          b={b}
          editing={editing}
          n={n}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null);
            setInfo(msg);
            load(b.weekStart);
          }}
        />
      )}
    </div>
  );
}

function Board({
  b,
  n,
  offered,
  onNew,
  onEdit,
}: {
  b: ScheduleBoard;
  n: (id: string) => string;
  offered: (s: SlotDto) => string[];
  onNew: (s: SlotDto) => void;
  onEdit: (l: BoardLesson) => void;
}) {
  const days = [...new Set(b.slots.map((s) => s.dateKey))];
  const times = [...new Set(b.slots.map((s) => s.time))].sort();
  const byKey = new Map(b.slots.map((s) => [`${s.dateKey} ${s.time}`, s]));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] table-fixed border-collapse text-xs">
        <thead>
          <tr>
            <th className="w-14" />
            {days.map((d) => {
              const { md, wd } = formatDay(d);
              return (
                <th key={d} className="border-b border-slate-200 pb-1 font-semibold text-slate-600">
                  {wd} <span className="font-normal text-slate-400">{md}</span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {times.map((t) => (
            <tr key={t}>
              <td className="border-b border-slate-100 pr-2 text-right align-top text-slate-500">{t}</td>
              {days.map((d) => {
                const slot = byKey.get(`${d} ${t}`);
                if (!slot) return <td key={d} className="border-b border-slate-100" />;
                const lessons = b.lessons.filter((l) => l.startAt === slot.startAt);
                const act = lessons.filter(active);
                const off = offered(slot);
                return (
                  <td key={d} className="border-b border-l border-slate-100 p-1 align-top">
                    <div className="space-y-1">
                      {lessons.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          disabled={!active(l)}
                          onClick={() => onEdit(l)}
                          title={l.warnings.join("\n")}
                          className={`block w-full rounded-md px-1.5 py-1 text-left ${
                            !active(l)
                              ? "bg-slate-50 text-slate-400 line-through"
                              : l.status === "CONFIRMED"
                                ? "bg-emerald-50 ring-1 ring-emerald-200 hover:bg-emerald-100"
                                : "bg-amber-50 ring-1 ring-amber-200 hover:bg-amber-100"
                          }`}
                        >
                          <div className="font-semibold">
                            {l.warnings.length > 0 && <span className="text-amber-600">⚠ </span>}
                            {n(l.studentId)}
                          </div>
                          <div className="text-slate-600">
                            {n(l.subjectId)}
                            {l.kind === "MANUAL" && "（手動）"} / {n(l.teacherId)}
                            {l.status === "CANCELLED" && "（取消）"}
                            {l.status === "ABSENT" && "（欠席）"}
                          </div>
                        </button>
                      ))}
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-slate-400">{off.join(" ")}</span>
                        {act.length < b.maxParallel && (
                          <button type="button" onClick={() => onNew(slot)} className="rounded px-1.5 text-sky-600 hover:bg-sky-50" aria-label={`${formatDateTime(slot.startAt)} に追加`}>
                            ＋
                          </button>
                        )}
                      </div>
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

function LessonEditor({
  b,
  editing,
  n,
  onClose,
  onSaved,
}: {
  b: ScheduleBoard;
  editing: Editing;
  n: (id: string) => string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [d, setD] = useState<LessonDraft>(editing.draft);
  const [check, setCheck] = useState<LessonCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const confirmed = editing.lesson?.status === "CONFIRMED";

  const subjects = b.subjects.filter((s) => b.assignments.some((a) => a.studentId === d.studentId && a.subjectId === s.id));
  const teachers = b.teachers.filter((t) => b.assignments.some((a) => a.studentId === d.studentId && a.subjectId === d.subjectId && a.teacherId === t.id));
  const complete = d.startAt && d.studentId && d.subjectId && d.teacherId;

  // 生徒を変えたら教科・講師を選び直す。担当が1人なら自動で選ぶ
  const set = (patch: Partial<LessonDraft>) => {
    setD((prev) => {
      const next = { ...prev, ...patch };
      if (patch.studentId !== undefined && patch.studentId !== prev.studentId) {
        const subs = b.subjects.filter((s) => b.assignments.some((a) => a.studentId === next.studentId && a.subjectId === s.id));
        next.subjectId = subs.some((s) => s.id === prev.subjectId) ? prev.subjectId : (subs[0]?.id ?? "");
      }
      const ts = b.assignments.filter((a) => a.studentId === next.studentId && a.subjectId === next.subjectId).map((a) => a.teacherId);
      if (!ts.includes(next.teacherId)) next.teacherId = ts.length === 1 ? ts[0]! : "";
      return next;
    });
  };

  useEffect(() => {
    setCheck(null);
    if (!complete) return;
    let stale = false;
    api.admin
      .checkLesson(d, editing.lesson?.id)
      .then((c) => !stale && setCheck(c))
      .catch((e) => !stale && setError(e.message));
    return () => {
      stale = true;
    };
  }, [d, complete, editing.lesson?.id]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = editing.lesson ? await api.admin.updateLesson(editing.lesson.id, d) : await api.admin.createLesson(d);
      onSaved(`保存しました${r.warnings.length ? `（注意: ${r.warnings.join("、")}）` : ""}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!editing.lesson) return;
    const msg = confirmed ? "この授業を取り消しますか？（記録は「取消」として残ります）" : "この授業を消しますか？";
    if (!confirm(msg)) return;
    try {
      await api.admin.deleteLesson(editing.lesson.id);
      onSaved(confirmed ? "取り消しました" : "消しました");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const student = b.students.find((s) => s.id === d.studentId);
  const select = "w-full rounded-md border border-slate-300 px-2 py-2 text-sm";
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/30 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-xl">
        <h3 className="text-lg font-bold">{editing.lesson ? "授業を直す" : "授業を追加"}</h3>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">日時</span>
          <select className={select} value={d.startAt} onChange={(e) => set({ startAt: e.target.value })}>
            {b.slots.map((s) => (
              <option key={s.startAt} value={s.startAt}>
                {formatDateTime(s.startAt)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">生徒</span>
          <select className={select} value={d.studentId} onChange={(e) => set({ studentId: e.target.value })}>
            <option value="">選んでください</option>
            {b.students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.loginCode} {s.name}
                {s.state !== "SUBMITTED" ? `（${STATE_LABEL[s.state]}）` : ""}
              </option>
            ))}
          </select>
          {student?.state === "SUBMITTED" && (
            <span className="mt-1 block text-xs text-slate-500">
              希望回数: {student.requests.map((r) => `${n(r.subjectId)} ${r.count}回`).join("、") || "なし"}
            </span>
          )}
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">教科</span>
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
          <span className="mb-1 block font-medium">講師（担当講師から選ぶ）</span>
          <select className={select} value={d.teacherId} onChange={(e) => set({ teacherId: e.target.value })} disabled={!d.subjectId}>
            <option value="">選んでください</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.loginCode} {t.name}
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
        <Notice kind="error">{error}</Notice>

        <div className="flex gap-2 pt-2">
          <SmallButton disabled={!complete || !check || check.errors.length > 0 || saving} onClick={save}>
            保存
          </SmallButton>
          <SmallButton variant="secondary" onClick={onClose}>
            やめる
          </SmallButton>
          {editing.lesson && (
            <SmallButton variant="danger" className="ml-auto" onClick={remove}>
              {confirmed ? "取消にする" : "消す"}
            </SmallButton>
          )}
        </div>
      </div>
    </div>
  );
}
