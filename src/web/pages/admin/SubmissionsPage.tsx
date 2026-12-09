/**
 * 管理者: 提出状況（週ごと）
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { formatDateTime, formatWeek } from "../../format";
import { Card, Notice, SmallButton } from "../../ui";
import type { SubmissionStatusView } from "../../../shared/submission-types";
import { addDays } from "../../../shared/time";

function Status({ submittedAt, off, studentOff }: { submittedAt: string | null; off: boolean; studentOff?: boolean }) {
  if (off) return <span className="text-slate-400">今週休み（管理者）</span>;
  if (!submittedAt) return <span className="font-semibold text-amber-700">未提出</span>;
  return (
    <span className="text-emerald-700">
      提出済み{studentOff ? "（今週は休み）" : ""}
      <span className="ml-1 text-xs text-slate-400">{formatDateTime(submittedAt)}</span>
    </span>
  );
}

/** 管理者: 週の提出状況とメッセージ */
export function SubmissionsPage() {
  const [v, setV] = useState<SubmissionStatusView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback((week?: string) => {
    api.admin.submissions(week).then(setV).catch((e) => setError(e.message));
  }, []);
  useEffect(() => load(), [load]);
  if (!v) return error ? <Notice kind="error">{error}</Notice> : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <SmallButton variant="secondary" onClick={() => load(addDays(v.weekStart, -7))}>
          ← 前の週
        </SmallButton>
        <span className="font-medium">{formatWeek(v.weekStart)}</span>
        <SmallButton variant="secondary" onClick={() => load(addDays(v.weekStart, 7))}>
          次の週 →
        </SmallButton>
      </div>

      <Card>
        <h3 className="mb-1 font-bold">講師</h3>
        <p className="mb-3 text-xs text-slate-500">締め切り: {formatDateTime(v.teacherDeadline)}</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-2">講師</th>
              <th>状態</th>
              <th>枠（うち希望）</th>
              <th>管理者へのメッセージ</th>
              <th>生徒へのメッセージ</th>
            </tr>
          </thead>
          <tbody>
            {v.teachers.map((t) => (
              <tr key={t.id} className="border-b border-slate-100 align-top last:border-0">
                <td className="py-2">
                  <span className="mr-2 font-mono text-slate-500">{t.loginCode}</span>
                  {t.name}
                </td>
                <td>
                  <Status submittedAt={t.submittedAt} off={t.isOffByAdmin} />
                </td>
                <td>{t.submittedAt ? `${t.slotCount}（${t.preferredCount}）` : "-"}</td>
                <td className="whitespace-pre-wrap">{t.messageToAdmin}</td>
                <td className="text-xs">
                  {t.messagesToStudents.map((m, i) => (
                    <div key={i}>
                      {m.body}
                      <span className="text-slate-400">（{m.studentNames.join("、") || "担当生徒全員"}）</span>
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card>
        <h3 className="mb-1 font-bold">生徒</h3>
        <p className="mb-3 text-xs text-slate-500">締め切り: {formatDateTime(v.studentDeadline)}</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-2">生徒</th>
              <th>状態</th>
              <th>行ける枠</th>
              <th>希望回数</th>
              <th>管理者へのメッセージ</th>
            </tr>
          </thead>
          <tbody>
            {v.students.map((s) => (
              <tr key={s.id} className="border-b border-slate-100 align-top last:border-0">
                <td className="py-2">
                  <span className="mr-2 font-mono text-slate-500">{s.loginCode}</span>
                  {s.name}
                </td>
                <td>
                  <Status submittedAt={s.submittedAt} off={s.isOffByAdmin} studentOff={s.isOff} />
                </td>
                <td>{s.submittedAt && !s.isOff ? s.slotCount : "-"}</td>
                <td>{s.submittedAt && !s.isOff ? s.requests.map((r) => `${r.subject} ${r.count}`).join("、") : "-"}</td>
                <td className="whitespace-pre-wrap">{s.messageToAdmin}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
