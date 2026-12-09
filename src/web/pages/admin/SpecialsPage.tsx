/**
 * 管理者: 特別授業の登録・変更・取消
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { formatDateTime } from "../../format";
import { Card, Notice, SmallButton, TextInput } from "../../ui";
import type { AdminSpecialDto, AdminSpecialView, SpecialInput } from "../../../shared/special-types";
import { jstHHMM, toJst } from "../../../shared/time";
import { StarIcon } from "../../icons";

const emptyForm = (today: string): SpecialInput => ({ title: "", subjectId: null, date: today, start: "19:00", end: "20:00", teacherId: "", studentIds: [], note: "" });
const toForm = (l: AdminSpecialDto): SpecialInput => ({
  title: l.title,
  subjectId: l.subjectId,
  date: toJst(new Date(l.startAt)).dateKey,
  start: jstHHMM(l.startAt),
  end: jstHHMM(l.endAt),
  teacherId: l.teacherId,
  studentIds: l.students.map((s) => s.id),
  note: l.note,
});
const STATE_LABEL = { before: "開く前", open: "開いている", closed: "閉じた" } as const;

/** 管理者: 特別授業の登録・変更・取消（日時・講師・対象の生徒を自由に） */
export function SpecialsPage() {
  const [v, setV] = useState<AdminSpecialView | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; form: SpecialInput } | null>(null);
  const [busy, setBusy] = useState(false);
  const today = toJst(new Date()).dateKey;

  const load = useCallback(() => {
    api.specials
      .admin()
      .then(setV)
      .catch((e) => setMsg({ text: (e as Error).message, err: true }));
  }, []);
  useEffect(load, [load]);

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      if (editing.id) await api.specials.update(editing.id, editing.form);
      else await api.specials.create(editing.form);
      setMsg({ text: editing.id ? "変更しました。講師と対象の生徒に知らせました" : "登録しました。講師と対象の生徒に知らせました", err: false });
      setEditing(null);
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };
  const act = async (text: string, fn: () => Promise<unknown>, done: string) => {
    if (!confirm(text)) return;
    try {
      await fn();
      setMsg({ text: done, err: false });
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };

  if (!v) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-slate-500">読み込み中…</p>;
  const pct = Math.min(100, Math.round((v.usage.minutes / v.usage.freeMinutes) * 100));

  return (
    <div className="space-y-4">
      {!v.dailyConfigured && (
        <Notice kind="info">
          特別授業のビデオ通話（Daily）はまだ設定されていません。登録・お知らせ・欠席の連絡・勤怠は使えますが、ルームには入れません（「準備中」と出ます）。設定の手順は docs/rooms-setup.md
          の「特別授業（Daily）」にあります。
        </Notice>
      )}
      {msg && <Notice kind={msg.err ? "error" : "success"}>{msg.text}</Notice>}

      <Card>
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold">今月の通話の目安（{v.usage.month}）</span>
          <span>
            {v.usage.minutes.toLocaleString()} / {v.usage.freeMinutes.toLocaleString()} 分
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full ${pct >= 80 ? "bg-amber-500" : "bg-violet-500"}`} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1 text-xs text-slate-500">人数×時間の合計（ルームの画面を開いていた時間）。Daily の無料枠は月 {v.usage.freeMinutes.toLocaleString()} 分です。</p>
      </Card>

      {editing ? (
        <SpecialForm v={v} editing={editing} setEditing={setEditing} onSave={save} busy={busy} />
      ) : (
        <SmallButton onClick={() => setEditing({ id: null, form: emptyForm(today) })}>＋ 特別授業を登録する</SmallButton>
      )}

      {v.lessons.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">登録した特別授業はありません。</p>
        </Card>
      ) : (
        v.lessons.map((l) => (
          <Card key={l.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className={l.cancelled ? "text-slate-400" : ""}>
                <div className="text-sm text-slate-500">
                  {formatDateTime(l.startAt)}〜{jstHHMM(l.endAt)}
                </div>
                <div className="text-lg font-bold">
                  <StarIcon className="mr-1 inline align-[-3px] text-violet-600" />
                  {l.title}
                  {l.subjectName && <span className="ml-2 text-sm font-normal text-slate-500">{l.subjectName}</span>}
                </div>
                <div className="text-sm">講師: {l.teacherName}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {l.cancelled ? (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">取消</span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">ルーム: {STATE_LABEL[l.room.state]}</span>
                )}
                {!l.cancelled && l.room.state === "open" && (
                  <Link to={`/special/${l.id}`} className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700">
                    ルームに入る
                  </Link>
                )}
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              対象の生徒（{l.students.length}人）:{" "}
              {l.students.map((s) => (s.absenceReportedAt ? `${s.name}（欠席 ${formatDateTime(s.absenceReportedAt)}）` : s.name)).join("、")}
            </p>
            {l.inside.length > 0 && <p className="mt-1 text-xs text-emerald-700">いまルームにいる人: {l.inside.map((p) => p.name).join("、")}</p>}
            {l.usedMinutes > 0 && <p className="mt-1 text-xs text-slate-500">通話の延べ時間: {l.usedMinutes}分</p>}
            {l.note && <p className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 p-2 text-sm">{l.note}</p>}
            <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              {!l.cancelled && (
                <>
                  <SmallButton variant="secondary" onClick={() => setEditing({ id: l.id, form: toForm(l) })}>
                    変更する
                  </SmallButton>
                  <SmallButton
                    variant="secondary"
                    onClick={() => act(`「${l.title}」を取り消しますか？\n講師と対象の生徒に知らせます。勤怠には入りません。`, () => api.specials.cancel(l.id), "取り消しました。講師と対象の生徒に知らせました")}
                  >
                    取り消す
                  </SmallButton>
                </>
              )}
              <SmallButton
                variant="danger"
                onClick={() => act(`「${l.title}」を削除しますか？\n記録（勤怠を含む）も消えます。お知らせは送りません。間違えて登録したときに使ってください。`, () => api.specials.remove(l.id), "削除しました")}
              >
                削除
              </SmallButton>
            </div>
          </Card>
        ))
      )}
    </div>
  );
}

function SpecialForm({
  v,
  editing,
  setEditing,
  onSave,
  busy,
}: {
  v: AdminSpecialView;
  editing: { id: string | null; form: SpecialInput };
  setEditing: (e: { id: string | null; form: SpecialInput } | null) => void;
  onSave: () => void;
  busy: boolean;
}) {
  const f = editing.form;
  const set = (patch: Partial<SpecialInput>) => setEditing({ ...editing, form: { ...f, ...patch } });
  const toggle = (id: string) => set({ studentIds: f.studentIds.includes(id) ? f.studentIds.filter((x) => x !== id) : [...f.studentIds, id] });
  const label = "mb-1 block text-xs font-semibold text-slate-600";
  const select = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  return (
    <Card>
      <h2 className="mb-3 font-bold">{editing.id ? "特別授業の変更" : "特別授業の登録"}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className={label}>名前</span>
          <TextInput className="w-full" value={f.title} maxLength={60} placeholder="例: 冬期の確認テスト対策" onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label>
          <span className={label}>日付</span>
          <TextInput type="date" className="w-full" value={f.date} onChange={(e) => set({ date: e.target.value })} />
        </label>
        <div className="flex gap-2">
          <label className="flex-1">
            <span className={label}>開始</span>
            <TextInput type="time" step={300} className="w-full" value={f.start} onChange={(e) => set({ start: e.target.value })} />
          </label>
          <label className="flex-1">
            <span className={label}>終了</span>
            <TextInput type="time" step={300} className="w-full" value={f.end} onChange={(e) => set({ end: e.target.value })} />
          </label>
        </div>
        <label>
          <span className={label}>講師</span>
          <select className={select} value={f.teacherId} onChange={(e) => set({ teacherId: e.target.value })}>
            <option value="">選んでください</option>
            {v.teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={label}>教科（任意）</span>
          <select className={select} value={f.subjectId ?? ""} onChange={(e) => set({ subjectId: e.target.value || null })}>
            <option value="">なし</option>
            {v.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <div className="sm:col-span-2">
          <div className="mb-1 flex items-center justify-between">
            <span className={label}>対象の生徒（{f.studentIds.length}人）</span>
            <span className="flex gap-2 text-xs">
              <button type="button" className="text-sky-700 hover:underline" onClick={() => set({ studentIds: v.students.map((s) => s.id) })}>
                全員
              </button>
              <button type="button" className="text-sky-700 hover:underline" onClick={() => set({ studentIds: [] })}>
                外す
              </button>
            </span>
          </div>
          <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2">
            {v.students.map((s) => (
              <label key={s.id} className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-slate-50">
                <input type="checkbox" checked={f.studentIds.includes(s.id)} onChange={() => toggle(s.id)} />
                {s.name}
              </label>
            ))}
          </div>
        </div>
        <label className="sm:col-span-2">
          <span className={label}>メモ（講師と生徒に見せる。任意）</span>
          <textarea className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" rows={3} maxLength={1000} value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </label>
      </div>
      <div className="mt-4 flex gap-2">
        <SmallButton disabled={busy} onClick={onSave}>
          {editing.id ? "変更して知らせる" : "登録して知らせる"}
        </SmallButton>
        <SmallButton variant="secondary" onClick={() => setEditing(null)}>
          やめる
        </SmallButton>
      </div>
    </Card>
  );
}
