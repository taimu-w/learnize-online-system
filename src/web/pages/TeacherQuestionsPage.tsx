/**
 * 講師の質問の画面（割り当てられた質問に回答する）
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime } from "../format";
import { Card, Notice, SmallButton } from "../ui";
import { MATH_HINT, MathText, MathTextarea } from "../MathText";
import { QUESTION_STATUS_LABEL, type StaffQuestion } from "../../shared/question-types";
import { AnswerHistory, StatusBadge } from "./QuestionParts";
import { AttachmentList, AttachmentPicker } from "../Attachments";
import type { AttachmentDto } from "../../shared/attachment-types";

/** 講師: 割り当てられた質問に回答する（管理者の確認後に生徒へ届く） */
export function TeacherQuestionsPage() {
  const [list, setList] = useState<StaffQuestion[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    api.teacher
      .questions()
      .then(setList)
      .catch((e) => setErr(e.message));
  }, []);
  useEffect(load, [load]);

  if (!list) return err ? <Notice kind="error">{err}</Notice> : <p className="text-slate-500">読み込み中…</p>;
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">質問</h2>
      <p className="text-sm text-slate-600">管理者が割り当てた質問です。回答は管理者が確認してから生徒に届きます（生徒には回答した講師の名前は出ません）。</p>
      {err && <Notice kind="error">{err}</Notice>}
      {list.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">割り当てられた質問はありません。</p>
        </Card>
      ) : (
        list.map((q) => <TeacherQuestionCard key={q.id} q={q} onChanged={load} />)
      )}
    </div>
  );
}

function TeacherQuestionCard({ q, onChanged }: { q: StaffQuestion; onChanged: () => void }) {
  const canAnswer = q.status === "ASSIGNED" || q.status === "RETURNED";
  const last = q.answers[q.answers.length - 1];
  const [body, setBody] = useState(q.status === "RETURNED" && last ? last.body : "");
  const [files, setFiles] = useState<AttachmentDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const send = async () => {
    setBusy(true);
    setErr("");
    try {
      await api.teacher.answer(q.id, body, files.map((f) => f.id));
      setFiles([]);
      onChanged();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">
          {formatDateTime(q.createdAt)} ／ {q.studentName}
          {q.studentGrade && `（${q.studentGrade}）`}
        </span>
        <StatusBadge status={q.status} overdue={q.overdue} label={QUESTION_STATUS_LABEL[q.status]} />
      </div>
      <MathText text={q.body} className="text-sm" />
      <AttachmentList items={q.attachments} />
      <AnswerHistory answers={q.answers} />
      {canAnswer && (
        <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
          {q.status === "RETURNED" && <Notice kind="error">差し戻されました。直す点を確認して、書き直してください。</Notice>}
          <MathTextarea label="回答" value={body} onChange={setBody} rows={6} />
          <AttachmentPicker value={files} onChange={setFiles} />
          <p className="text-xs text-slate-500">{MATH_HINT}</p>
          {err && <Notice kind="error">{err}</Notice>}
          <SmallButton onClick={send} disabled={busy || !body.trim()}>
            回答を管理者に送る
          </SmallButton>
        </div>
      )}
    </Card>
  );
}
