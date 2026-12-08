/**
 * 振り返りの画面（生徒・講師・塾長で共通。役割ごとに見られる項目はサーバーが出し分ける）
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "../api";
import { formatDateTime } from "../format";
import { Card, Notice, SmallButton } from "../ui";
import { MATH_HINT, MathText, MathTextarea } from "../MathText";
import type { ReflectionItem, ReflectionListView, UnderstandingGrade } from "../../shared/reflection-types";
import type { Role } from "../../shared/roles";

type Filters = { studentId: string; subjectId: string; mine: boolean };

/**
 * 振り返り（生徒・講師・塾長で共通の画面）。
 * - 生徒: 自分の授業の振り返りを書く・見る
 * - 講師: 自分の授業の振り返りを書く。ほかの講師の授業の振り返りも見られる
 * - 塾長: すべて見る（書かない）
 */
export function ReflectionsPage({ role }: { role: Role }) {
  const [view, setView] = useState<ReflectionListView | null>(null);
  const [filters, setFilters] = useState<Filters>({ studentId: "", subjectId: "", mine: false });
  const [err, setErr] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(() => {
    setErr("");
    api
      .reflections(filters)
      .then(setView)
      .catch((e) => setErr(e.message));
  }, [filters]);
  useEffect(load, [load]);

  const more = async () => {
    if (!view?.nextBefore) return;
    setLoadingMore(true);
    try {
      const next = await api.reflections({ ...filters, before: view.nextBefore });
      setView({ ...next, items: [...view.items, ...next.items] });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };

  const replaceItem = (item: ReflectionItem) =>
    setView((v) => (v ? { ...v, items: v.items.map((i) => (i.lessonId === item.lessonId ? item : i)) } : v));

  if (!view) return err ? <Notice kind="error">{err}</Notice> : <p className="text-slate-500">読み込み中…</p>;

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">振り返り</h2>
      {role !== "ADMIN" && (
        <p className="text-sm text-slate-600">
          授業が始まった後に書けます。記入は任意で、あとから直せます。
          {role === "STUDENT" && "「できなかったところ」は次の授業の前に表示されます。"}
          {role === "TEACHER" &&
            "「次回引き継ぎ」は次の授業の前に表示されます。「授業報告」は塾長とあなただけが見られます。授業が長引いたときは、延長時間を入れると勤怠に入ります。"}
        </p>
      )}
      {role !== "STUDENT" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select
            className="rounded-md border border-slate-300 px-2 py-1.5"
            value={filters.studentId}
            onChange={(e) => setFilters({ ...filters, studentId: e.target.value })}
          >
            <option value="">生徒: すべて</option>
            {view.students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            className="rounded-md border border-slate-300 px-2 py-1.5"
            value={filters.subjectId}
            onChange={(e) => setFilters({ ...filters, subjectId: e.target.value })}
          >
            <option value="">教科: すべて</option>
            {view.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {role === "TEACHER" && (
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={filters.mine} onChange={(e) => setFilters({ ...filters, mine: e.target.checked })} />
              自分の授業だけ
            </label>
          )}
        </div>
      )}
      {err && <Notice kind="error">{err}</Notice>}
      {view.items.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">振り返りのある授業はまだありません。</p>
        </Card>
      ) : (
        view.items.map((item) => <ReflectionCard key={item.lessonId} item={item} role={role} onSaved={replaceItem} />)
      )}
      {view.nextBefore && (
        <SmallButton variant="secondary" className="w-full" onClick={more} disabled={loadingMore}>
          もっと前の授業を見る
        </SmallButton>
      )}
    </div>
  );
}

function ReflectionCard({ item, role, onSaved }: { item: ReflectionItem; role: Role; onSaved: (i: ReflectionItem) => void }) {
  const [editing, setEditing] = useState(false);
  const canWrite = item.canWriteStudent || item.canWriteTeacher;
  const sr = item.student;
  const tr = item.teacher;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="font-bold">{formatDateTime(item.startAt)}</span>
          <span className="ml-2 text-sm">{item.subjectName}</span>
        </div>
        {role !== "STUDENT" && (
          <div className="text-xs text-slate-500">
            生徒 {item.studentName} ／ 講師 {item.teacherName}
          </div>
        )}
      </div>

      {editing && item.canWriteStudent ? (
        <StudentForm item={item} onDone={(i) => (setEditing(false), i && onSaved(i))} />
      ) : editing && item.canWriteTeacher ? (
        <TeacherForm item={item} onDone={(i) => (setEditing(false), i && onSaved(i))} />
      ) : (
        <div className="space-y-3 text-sm">
          <Section title={role === "STUDENT" ? "あなたの振り返り" : "生徒の振り返り"}>
            {sr && (sr.good || sr.bad) ? (
              <>
                <Item label="できたところ" text={sr.good} />
                <Item label="できなかったところ" text={sr.bad} />
              </>
            ) : (
              <Empty />
            )}
          </Section>
          <Section title={role === "STUDENT" ? "講師から" : `講師の振り返り${tr?.teacherName ? `（${tr.teacherName}）` : ""}`}>
            {item.extension && item.extension.minutes > 0 && (
              <div>
                <span className="text-xs text-slate-500">延長時間</span>{" "}
                <span className="font-bold text-amber-700">{item.extension.minutes}分</span>
                {item.extension.source === "ROOM" && <span className="ml-1 text-xs text-slate-500">（ルームの記録から）</span>}
              </div>
            )}
            {tr ? (
              <>
                {tr.understanding && (
                  <div>
                    <span className="text-xs text-slate-500">理解度</span>{" "}
                    <span className="rounded bg-sky-100 px-2 py-0.5 font-bold text-sky-800">{tr.understanding}</span>
                  </div>
                )}
                <Item label="生徒へのコメント" text={tr.comment} />
                {tr.handover !== null && <Item label="次回引き継ぎ" text={tr.handover} />}
                {tr.report !== null && <Item label="授業報告" text={tr.report} />}
              </>
            ) : (
              !(item.extension && item.extension.minutes > 0) && <Empty />
            )}
          </Section>
          {canWrite && (
            <SmallButton variant="secondary" onClick={() => setEditing(true)}>
              {(item.canWriteStudent ? sr : tr) ? "振り返りを直す" : "振り返りを書く"}
            </SmallButton>
          )}
        </div>
      )}
    </Card>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <div className="mb-1 text-xs font-semibold text-slate-600">{title}</div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Item({ label, text }: { label: string; text: string }) {
  if (!text) return null;
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <MathText text={text} />
    </div>
  );
}

const Empty = () => <p className="text-xs text-slate-400">未記入</p>;

function StudentForm({ item, onDone }: { item: ReflectionItem; onDone: (i: ReflectionItem | null) => void }) {
  const [good, setGood] = useState(item.student?.good ?? "");
  const [bad, setBad] = useState(item.student?.bad ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      await api.student.saveReflection(item.lessonId, { good, bad });
      onDone({ ...item, student: { good: good.trim(), bad: bad.trim(), updatedAt: new Date().toISOString() } });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <MathTextarea label="できたところ" value={good} onChange={setGood} />
      <MathTextarea label="できなかったところ" value={bad} onChange={setBad} />
      <p className="text-xs text-slate-500">{MATH_HINT}</p>
      {err && <Notice kind="error">{err}</Notice>}
      <div className="flex gap-2">
        <SmallButton onClick={save} disabled={busy}>
          保存
        </SmallButton>
        <SmallButton variant="secondary" onClick={() => onDone(null)} disabled={busy}>
          やめる
        </SmallButton>
      </div>
    </div>
  );
}

function TeacherForm({ item, onDone }: { item: ReflectionItem; onDone: (i: ReflectionItem | null) => void }) {
  const tr = item.teacher;
  const [understanding, setUnderstanding] = useState<UnderstandingGrade | null>(tr?.understanding ?? null);
  const [comment, setComment] = useState(tr?.comment ?? "");
  const [handover, setHandover] = useState(tr?.handover ?? "");
  const [report, setReport] = useState(tr?.report ?? "");
  const ext = item.extension;
  const [extension, setExtension] = useState(String(ext?.minutes ?? 0));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    const extensionMinutes = Number(extension || "0");
    if (!ext?.locked && (!Number.isInteger(extensionMinutes) || extensionMinutes < 0)) {
      setErr("延長時間は0以上の整数（分）で入力してください");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      await api.teacher.saveReflection(item.lessonId, {
        understanding,
        comment,
        handover,
        report,
        ...(ext?.locked ? {} : { extensionMinutes }),
      });
      onDone({
        ...item,
        teacher: {
          understanding,
          comment: comment.trim(),
          handover: handover.trim(),
          report: report.trim(),
          teacherName: tr?.teacherName || item.teacherName,
          updatedAt: new Date().toISOString(),
        },
        extension: ext?.locked || !ext ? ext : { ...ext, minutes: extensionMinutes, source: extensionMinutes > 0 ? "TEACHER" : null },
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <div>
        <span className="mb-1 block text-sm font-medium text-slate-700">理解度評価</span>
        <div className="flex gap-2">
          {(["A", "B", "C"] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setUnderstanding(understanding === g ? null : g)}
              className={`h-10 w-12 rounded-lg text-base font-bold ring-1 ${understanding === g ? "bg-sky-600 text-white ring-sky-600" : "bg-white text-slate-700 ring-slate-300"}`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>
      <MathTextarea label="生徒へのコメント（生徒本人も見られます）" value={comment} onChange={setComment} />
      <MathTextarea label="次回引き継ぎ（講師全員と塾長が見られます）" value={handover} onChange={setHandover} />
      <MathTextarea label="授業報告（あなたと塾長だけが見られます）" value={report} onChange={setReport} />
      <div>
        <span className="mb-1 block text-sm font-medium text-slate-700">延長時間（予定より長引いたとき。勤怠に入ります）</span>
        {ext?.locked ? (
          <p className="text-sm text-slate-600">
            {ext.minutes}分
            {ext.source === "ROOM" ? (
              <>
                （ルームの退室時刻から自動で入れました
                {ext.delayMinutes > 0 && <>。前の授業が延びるなどで {ext.delayMinutes}分遅れて始まった分は、延長に数えていません</>}
                。違うときは塾長に連絡してください）
              </>
            ) : (
              "（塾長が勤怠を直した授業です。変えたいときは塾長に連絡してください）"
            )}
          </p>
        ) : (
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              className="w-24 rounded-md border border-slate-300 px-2 py-1.5 text-right"
              value={extension}
              onChange={(e) => setExtension(e.target.value)}
            />
            <span className="text-sm">分</span>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">{MATH_HINT}</p>
      {err && <Notice kind="error">{err}</Notice>}
      <div className="flex gap-2">
        <SmallButton onClick={save} disabled={busy}>
          保存
        </SmallButton>
        <SmallButton variant="secondary" onClick={() => onDone(null)} disabled={busy}>
          やめる
        </SmallButton>
      </div>
    </div>
  );
}
