/**
 * 振り返りの記入欄（生徒・講師）。保存したら onDone に新しい内容を渡す（やめたら null）
 */
import { useState } from "react";
import { api } from "../api";
import { Notice, SmallButton } from "../ui";
import { MATH_HINT, MathTextarea } from "../MathText";
import type { ReflectionItem, UnderstandingGrade } from "../../shared/reflection-types";

/** 生徒の振り返りの記入（できたところ・できなかったところ） */
export function StudentForm({ item, onDone }: { item: ReflectionItem; onDone: (i: ReflectionItem | null) => void }) {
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

/** 講師の振り返りの記入（理解度・コメント・引き継ぎ・報告・延長時間） */
export function TeacherForm({ item, onDone }: { item: ReflectionItem; onDone: (i: ReflectionItem | null) => void }) {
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
      <MathTextarea label="次回引き継ぎ（講師全員と管理者が見られます）" value={handover} onChange={setHandover} />
      <MathTextarea label="授業報告（あなたと管理者だけが見られます）" value={report} onChange={setReport} />
      <div>
        <span className="mb-1 block text-sm font-medium text-slate-700">延長時間（予定より長引いたとき。勤怠に入ります）</span>
        {ext?.locked ? (
          <p className="text-sm text-slate-600">
            {ext.minutes}分
            {ext.source === "ROOM" ? (
              <>
                （ルームの退室時刻から自動で入れました
                {ext.delayMinutes > 0 && <>。前の授業が延びるなどで {ext.delayMinutes}分遅れて始まった分は、延長に数えていません</>}
                。違うときは管理者に連絡してください）
              </>
            ) : (
              "（管理者が勤怠を直した授業です。変えたいときは管理者に連絡してください）"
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
