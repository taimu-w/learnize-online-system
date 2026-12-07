import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { formatDateTime } from "../../format";
import { Card, Notice, SmallButton } from "../../ui";
import { MathText } from "../../MathText";
import { AnswerHistory, StatusBadge } from "../QuestionParts";
import { AttachmentList } from "../../Attachments";
import { toJst } from "../../../shared/time";
import {
  QUESTION_STATUS_LABEL,
  type AdminQuestionsView,
  type AnswerCountsView,
  type QuestionStatusCode,
  type StaffQuestion,
} from "../../../shared/question-types";

type Tab = "open" | "done";

/** 塾長: 質問の割り当て・回答の承認／差し戻し・講師ごとの回答件数 */
export function QuestionsPage() {
  const [view, setView] = useState<AdminQuestionsView | null>(null);
  const [tab, setTab] = useState<Tab>("open");
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const load = useCallback(() => {
    api.admin
      .questions()
      .then(setView)
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ text: done, err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
    load();
  };

  if (!view) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-slate-500">読み込み中…</p>;
  const open = view.questions.filter((q) => q.status !== "ANSWERED");
  const done = view.questions.filter((q) => q.status === "ANSWERED");
  const count = (s: QuestionStatusCode) => open.filter((q) => q.status === s).length;
  const overdue = open.filter((q) => q.overdue).length;
  const shown = tab === "open" ? open : done;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>未割り当て {count("SUBMITTED")}</span>
        <span>回答待ち {count("ASSIGNED") + count("RETURNED")}</span>
        <span className="font-semibold text-sky-700">確認待ち {count("REVIEW")}</span>
        {overdue > 0 && <span className="font-semibold text-red-700">期限超過 {overdue}</span>}
        <span className="text-xs text-slate-500">期限の目安: 質問から{view.dueDays}日（「曜日・時間・締め切り」で変更）</span>
      </div>
      <div className="flex gap-2">
        {(["open", "done"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tab === t ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-700"}`}
          >
            {t === "open" ? `対応中（${open.length}）` : `承認済み（${done.length}）`}
          </button>
        ))}
      </div>
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      {shown.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">{tab === "open" ? "対応中の質問はありません。" : "承認済みの質問はまだありません。"}</p>
        </Card>
      ) : (
        shown.map((q) => <AdminQuestionCard key={q.id} q={q} teachers={view.teachers} act={act} />)
      )}
      <AnswerCounts />
    </div>
  );
}

function AdminQuestionCard({
  q,
  teachers,
  act,
}: {
  q: StaffQuestion;
  teachers: AdminQuestionsView["teachers"];
  act: (fn: () => Promise<unknown>, done: string) => Promise<void>;
}) {
  const [teacherId, setTeacherId] = useState(q.teacherId ?? "");
  const [comment, setComment] = useState("");
  const [returning, setReturning] = useState(false);
  return (
    <Card>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-slate-500">
          {formatDateTime(q.createdAt)} ／ {q.studentName}
          {q.studentGrade && `（${q.studentGrade}）`} ／ 期限の目安 {formatDateTime(q.dueAt)}
        </span>
        <StatusBadge status={q.status} overdue={q.overdue} label={QUESTION_STATUS_LABEL[q.status]} />
      </div>
      <MathText text={q.body} className="text-sm" />
      <AttachmentList items={q.attachments} />
      <AnswerHistory answers={q.answers} showTeacher />

      {q.status !== "ANSWERED" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm">
          <span>担当</span>
          <select className="rounded-md border border-slate-300 px-2 py-1.5" value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
            <option value="">講師を選ぶ</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <SmallButton
            variant="secondary"
            disabled={!teacherId || teacherId === q.teacherId}
            onClick={() => {
              if (q.status === "REVIEW" && !confirm("確認待ちの回答があります。割り当て直すと、その回答は取り下げになります。よろしいですか？")) return;
              void act(() => api.admin.assignQuestion(q.id, teacherId), q.teacherId ? "割り当て直しました" : "割り当てました");
            }}
          >
            {q.teacherId ? "割り当て直す" : "割り当てる"}
          </SmallButton>
        </div>
      )}

      {q.status === "REVIEW" && (
        <div className="mt-3 space-y-2">
          {returning ? (
            <>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">直す点（講師に届きます）</span>
                <textarea
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              </label>
              <div className="flex gap-2">
                <SmallButton variant="danger" disabled={!comment.trim()} onClick={() => act(() => api.admin.returnAnswer(q.id, comment), "差し戻しました")}>
                  差し戻す
                </SmallButton>
                <SmallButton variant="secondary" onClick={() => setReturning(false)}>
                  やめる
                </SmallButton>
              </div>
            </>
          ) : (
            <div className="flex gap-2">
              <SmallButton
                onClick={() => {
                  if (confirm("この回答を承認して、生徒に届けますか？")) void act(() => api.admin.approveAnswer(q.id), "承認しました。生徒に届きました");
                }}
              >
                承認して生徒に届ける
              </SmallButton>
              <SmallButton variant="secondary" onClick={() => setReturning(true)}>
                差し戻す…
              </SmallButton>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

const thisMonth = () => {
  const p = toJst(new Date());
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
};

/** 講師ごとの回答件数（承認した月で数える） */
function AnswerCounts() {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<AnswerCountsView | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    api.admin
      .answerCounts(month)
      .then((d) => (setData(d), setErr("")))
      .catch((e) => setErr(e.message));
  }, [month]);
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h3 className="font-bold">講師ごとの回答件数</h3>
        <input type="month" className="rounded-md border border-slate-300 px-2 py-1 text-sm" value={month} onChange={(e) => setMonth(e.target.value)} />
      </div>
      {err && <Notice kind="error">{err}</Notice>}
      {data && (
        <table className="text-sm">
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.teacherId}>
                <td className="py-1 pr-6">{r.teacherName}</td>
                <td className="py-1 text-right font-semibold">{r.count}件</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2 text-xs text-slate-500">その月に承認した回答の数です（勤怠には含めません）。</p>
    </Card>
  );
}
