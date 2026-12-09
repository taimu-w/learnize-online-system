/**
 * LINE 連携の案内（連携コードを出し、連携できたかを数秒ごとに確かめる）
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime } from "../format";
import { Card, Notice, SmallButton } from "../ui";
import type { MyLineView } from "../../shared/line-types";
import { usePolling } from "../usePolling";

/** 自分の LINE 連携（生徒・講師・管理者で共通）。友だち追加 → コードを出す → LINE でコードを送る */
export function LineLinkCard({ role }: { role: "STUDENT" | "TEACHER" | "ADMIN" }) {
  const [v, setV] = useState<MyLineView | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const load = useCallback(() => {
    api.line.me().then(setV).catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(load, [load]);

  // コードを出しているあいだは、連携できたかを数秒ごとに確かめる
  usePolling(load, 4000, !!v?.code && !v.linked);

  if (!v) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-slate-500">読み込み中…</p>;

  const issue = async () => {
    try {
      await api.line.issueCode();
      setMsg(null);
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };
  const unlink = async () => {
    if (!confirm("LINE の連携を解除しますか？\n解除すると、お知らせはメールで届きます。")) return;
    await api.line.unlink();
    setMsg({ text: "連携を解除しました", err: false });
    load();
  };

  const what =
    role === "STUDENT"
      ? "日程の確定、予定の提出のお願い、当日の授業の変更"
      : role === "TEACHER"
        ? "日程の確定、シフトの提出のお願い、当日の授業の変更、生徒の欠席連絡"
        : "生徒の欠席連絡、当日の授業の変更";

  return (
    <Card>
      <h3 className="mb-1 font-bold">LINE 連携</h3>
      <p className="mb-3 text-sm text-slate-600">
        連携すると、{what}のお知らせが LINE に届きます。連携しないときは、メールで届きます。{role !== "ADMIN" && "LINE のお知らせをメールで受け取りたいときは、下の「通知の受け取り方」で変えられます。"}
      </p>
      {msg && (
        <div className="mb-3">
          <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>
        </div>
      )}
      {!v.configured ? (
        <p className="text-sm text-slate-500">LINE の連携はまだ準備中です。</p>
      ) : v.linked ? (
        <div className="space-y-3">
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
            連携しています{v.linkedAt && <span className="ml-1 font-normal">（{formatDateTime(v.linkedAt)}）</span>}
          </p>
          <SmallButton variant="secondary" onClick={unlink}>
            連携を解除する
          </SmallButton>
        </div>
      ) : (
        <ol className="space-y-4 text-sm">
          <li>
            <div className="mb-2 font-semibold">1. 塾の LINE 公式アカウントを友だちに追加する</div>
            {v.friendUrl ? (
              <a
                href={v.friendUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block rounded-lg bg-[#06C755] px-4 py-2 font-semibold text-white"
              >
                友だち追加
              </a>
            ) : (
              <span className="text-slate-500">（友だち追加のURLを管理者が準備中です）</span>
            )}
          </li>
          <li>
            <div className="mb-2 font-semibold">2. コードを出して、LINE のトークに送る</div>
            {v.code ? (
              <div className="space-y-2">
                <div className="select-all rounded-lg bg-slate-100 py-3 text-center font-mono text-3xl font-bold tracking-widest">{v.code.code}</div>
                <p className="text-xs text-slate-500">
                  この6桁の数字を、塾の LINE 公式アカウントのトークに送ってください。{formatDateTime(v.code.expiresAt)} まで使えます。送ると、この画面が「連携しています」に変わります。
                </p>
                <SmallButton variant="secondary" onClick={issue}>
                  コードを出し直す
                </SmallButton>
              </div>
            ) : (
              <SmallButton onClick={issue}>コードを出す</SmallButton>
            )}
          </li>
        </ol>
      )}
    </Card>
  );
}

export function LinePage({ role }: { role: "STUDENT" | "TEACHER" }) {
  return <LineLinkCard role={role} />;
}
