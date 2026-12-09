/**
 * 管理者: 通知の記録（送った・送れなかったメールと LINE）と、テストの送信
 */
import { useEffect, useState } from "react";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { formatDateTime } from "../../format";
import { Card, Notice, SmallButton } from "../../ui";
import type { NotificationsView } from "../../../shared/notification-types";

const KIND_LABEL: Record<string, string> = {
  WEEK_CONFIRMED: "日程の確定",
  LESSON_ADDED: "授業の追加",
  LESSON_CHANGED: "授業の変更",
  LESSON_CANCELLED: "授業の取消",
  TEACHER_REMINDER: "講師への催促",
  STUDENT_REMINDER: "生徒への催促",
  NO_SUBMISSION_NOTICE: "未提出の連絡",
  MORNING_REMINDER: "当日の朝",
  BEFORE_LESSON: "授業の前",
  ABSENCE_REPORTED: "欠席連絡",
  QUESTION_SUBMITTED: "質問が届いた",
  QUESTION_ASSIGNED: "質問の割り当て",
  ANSWER_SUBMITTED: "回答の確認",
  ANSWER_RETURNED: "回答の差し戻し",
  ANSWER_APPROVED: "回答が届いた",
  CHAT_UNREAD_EMAIL: "チャットの未読（メール）",
  CHAT_UNREAD_LINE: "チャットの未読（LINE）",
  EMAIL_CHANGED: "メールアドレスの変更",
};
const STATUS: Record<string, { label: string; cls: string }> = {
  SENT: { label: "送信済み", cls: "text-emerald-700" },
  PENDING: { label: "送信待ち", cls: "text-sky-700" },
  FAILED: { label: "失敗", cls: "font-semibold text-red-700" },
  NOT_CONFIGURED: { label: "未送信（Gmail未設定）", cls: "text-slate-500" },
};

/** 管理者: 通知（メール・LINE）の記録 */
export function NotificationsPage() {
  const { me } = useAuth();
  const [v, setV] = useState<NotificationsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [test, setTest] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  async function sendTest() {
    setSending(true);
    setTest(null);
    try {
      const r = await api.admin.sendTestMail();
      setTest({ kind: "info", text: `${r.to} にテストメールを送りました。届いているか確かめてください（迷惑メールのフォルダも）。` });
    } catch (e) {
      setTest({ kind: "error", text: (e as Error).message });
    } finally {
      setSending(false);
    }
  }
  useEffect(() => {
    api.admin.notifications().then(setV).catch((e) => setError(e.message));
  }, []);
  if (!v) return error ? <Notice kind="error">{error}</Notice> : null;

  return (
    <div className="space-y-4">
      {!v.mailConfigured && (
        <Notice kind="error">
          {"メールの送信が設定されていません。通知は下に記録されますが、実際には送られていません。\n塾用の Gmail の値（GMAIL_USER・GMAIL_CLIENT_ID・GMAIL_CLIENT_SECRET・GMAIL_REFRESH_TOKEN）を、サーバーの環境変数に設定すると送られるようになります（手順は docs/deploy.md）。"}
        </Notice>
      )}
      {v.mailConfigured && me?.role === "ADMIN" && (
        <Card>
          <h3 className="mb-1 font-bold">メールの送信</h3>
          <p className="mb-3 text-sm text-slate-600">設定ができているか、塾長（管理者のトップ）に選んだ講師のメールアドレスにテストメールを送って確かめられます。</p>
          <SmallButton onClick={sendTest} disabled={sending}>
            {sending ? "送信中…" : "テストメールを送る"}
          </SmallButton>
          {test && (
            <div className="mt-3">
              <Notice kind={test.kind}>{test.text}</Notice>
            </div>
          )}
        </Card>
      )}
      {v.gradePromotion && (
        <Card>
          <h3 className="mb-1 font-bold">学年の更新（{v.gradePromotion.year}年4月）</h3>
          <p className="text-sm">
            {formatDateTime(v.gradePromotion.ranAt)} に {v.gradePromotion.promoted} 人の学年を上げました。
          </p>
          {v.gradePromotion.unknown.length > 0 && (
            <p className="mt-1 text-sm text-amber-700">
              学年の書き方が違うため更新しなかった生徒: {v.gradePromotion.unknown.map((u) => `${u.loginCode} ${u.name}（${u.grade}）`).join("、")}
              。「生徒・講師」タブで直してください。
            </p>
          )}
        </Card>
      )}
      <Card>
        <h3 className="mb-1 font-bold">通知の記録（新しい順・最大300件）</h3>
        <p className="mb-3 text-xs text-slate-500">
          件名を押すと本文が見えます。失敗したものは3回まで送り直します。LINE と連携した人には、日程の確定・催促・未提出の連絡・欠席連絡・当日の変更を LINE で送ります（送れなければメール）。
        </p>
        {v.rows.length === 0 ? (
          <p className="text-sm text-slate-500">まだありません</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2">日時</th>
                <th>種類</th>
                <th>宛先</th>
                <th>件名</th>
                <th>状態</th>
              </tr>
            </thead>
            <tbody>
              {v.rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 align-top last:border-0">
                  <td className="whitespace-nowrap py-2 pr-2 text-xs text-slate-500">{formatDateTime(r.sentAt ?? r.createdAt)}</td>
                  <td className="whitespace-nowrap pr-2">{KIND_LABEL[r.kind] ?? r.kind}</td>
                  <td className="pr-2">
                    {r.name}
                    <div className="text-xs text-slate-400">{r.channel === "LINE" ? "LINE" : r.toEmail}</div>
                  </td>
                  <td className="pr-2">
                    <button type="button" className="text-left text-sky-700 hover:underline" onClick={() => setOpen(open === r.id ? null : r.id)}>
                      {r.subject}
                    </button>
                    {open === r.id && <pre className="mt-2 whitespace-pre-wrap rounded bg-slate-50 p-2 font-sans text-xs">{r.body}</pre>}
                  </td>
                  <td className={`whitespace-nowrap ${STATUS[r.status]?.cls ?? ""}`}>
                    {STATUS[r.status]?.label ?? r.status}
                    {r.error && <div className="max-w-48 text-xs text-red-600">{r.error}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
