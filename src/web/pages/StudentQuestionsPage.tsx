/**
 * 生徒の質問の画面（質問を送る・回答を見る）
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime } from "../format";
import { Card, Notice, SmallButton } from "../ui";
import { MATH_HINT, MathText, MathTextarea } from "../MathText";
import type { StudentQuestion } from "../../shared/question-types";
import type { AttachmentDto } from "../../shared/attachment-types";
import { AttachmentList, AttachmentPicker } from "../Attachments";

const STATUS_COLOR: Record<StudentQuestion["status"], string> = {
  受付済み: "bg-slate-100 text-slate-700",
  解答中: "bg-amber-50 text-amber-800",
  解答済み: "bg-emerald-50 text-emerald-700",
};

/** 生徒: 質問を送る・自分の質問と回答を見る */
export function StudentQuestionsPage() {
  const [list, setList] = useState<StudentQuestion[] | null>(null);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<AttachmentDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);

  const load = useCallback(() => {
    api.student
      .questions()
      .then(setList)
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(load, [load]);

  const send = async () => {
    if (!body.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.student.ask(body, files.map((f) => f.id));
      setBody("");
      setFiles([]);
      setMsg({ text: "質問を送りました。回答が届いたらここに表示されます", err: false });
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">質問</h2>
      <Card>
        <div className="space-y-3">
          <MathTextarea label="質問の内容" value={body} onChange={setBody} rows={5} placeholder="教科・問題の番号・どこが分からないかを書いてください" />
          <AttachmentPicker value={files} onChange={setFiles} />
          <p className="text-xs text-slate-500">{MATH_HINT}。質問と回答はほかの生徒には見えません。</p>
          <SmallButton onClick={send} disabled={busy || !body.trim()}>
            質問を送る
          </SmallButton>
        </div>
      </Card>
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      {list === null ? (
        <p className="text-slate-500">読み込み中…</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500">まだ質問はありません。</p>
      ) : (
        list.map((q) => (
          <Card key={q.id}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500">{formatDateTime(q.createdAt)}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_COLOR[q.status]}`}>{q.status}</span>
            </div>
            <MathText text={q.body} className="text-sm" />
            <AttachmentList items={q.attachments} />
            {q.answer !== null && (
              <div className="mt-3 rounded-lg bg-emerald-50 p-3">
                <div className="mb-1 text-xs font-semibold text-emerald-800">
                  回答{q.answeredAt ? `（${formatDateTime(q.answeredAt)}）` : ""}
                </div>
                <MathText text={q.answer} className="text-sm" />
                <AttachmentList items={q.answerAttachments} />
              </div>
            )}
          </Card>
        ))
      )}
    </div>
  );
}
