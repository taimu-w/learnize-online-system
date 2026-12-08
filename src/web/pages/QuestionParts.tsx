/**
 * 質問機能の画面で共通の部品（状態の印、回答のやり取り）
 */
import { formatDateTime } from "../format";
import { MathText } from "../MathText";
import { AttachmentList } from "../Attachments";
import type { AnswerHistoryItem, QuestionStatusCode } from "../../shared/question-types";

const COLOR: Record<QuestionStatusCode, string> = {
  SUBMITTED: "bg-slate-100 text-slate-700",
  ASSIGNED: "bg-amber-50 text-amber-800",
  REVIEW: "bg-sky-50 text-sky-800",
  RETURNED: "bg-red-50 text-red-700",
  ANSWERED: "bg-emerald-50 text-emerald-700",
};

export function StatusBadge({ status, overdue, label }: { status: QuestionStatusCode; overdue: boolean; label: string }) {
  return (
    <span className="flex items-center gap-1">
      {overdue && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">期限超過</span>}
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${COLOR[status]}`}>{label}</span>
    </span>
  );
}

const REVIEW_LABEL = { PENDING: "確認待ち", APPROVED: "承認", RETURNED: "差し戻し" } as const;

/** 回答のやり取り（古い順） */
export function AnswerHistory({ answers, showTeacher = false }: { answers: AnswerHistoryItem[]; showTeacher?: boolean }) {
  if (answers.length === 0) return null;
  return (
    <div className="mt-3 space-y-2">
      {answers.map((a) => (
        <div key={a.id} className={`rounded-lg p-3 text-sm ${a.review === "APPROVED" ? "bg-emerald-50" : "bg-slate-50"}`}>
          <div className="mb-1 text-xs text-slate-500">
            回答 {formatDateTime(a.submittedAt)}
            {showTeacher && ` ／ ${a.teacherName}`} ／ {REVIEW_LABEL[a.review]}
          </div>
          <MathText text={a.body} />
          <AttachmentList items={a.attachments} />
          {a.review === "RETURNED" && a.reviewComment && (
            <div className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-800">
              <div className="font-semibold">直す点</div>
              <MathText text={a.reviewComment} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
