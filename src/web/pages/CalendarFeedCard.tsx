/**
 * カレンダーの購読 URL（iCal）の発行・コピー・停止。仕様は docs/spec/15-calendar.md
 */
import { useEffect, useState } from "react";
import { api } from "../api";
import { Card, Notice, SmallButton } from "../ui";
import type { MyCalendarView } from "../../shared/calendar-types";

export function CalendarFeedCard({ role }: { role: "STUDENT" | "TEACHER" }) {
  const [v, setV] = useState<MyCalendarView | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.myPage.calendar().then(setV).catch((e) => setMsg({ text: e.message, err: true }));
  }, []);

  if (!v) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-slate-500">読み込み中…</p>;

  const url = v.feedPath ? `${window.location.origin}${v.feedPath}` : null;
  const webcal = url?.replace(/^https?:\/\//, "webcal://") ?? "";
  const run = async (fn: () => Promise<MyCalendarView>, done: string) => {
    setBusy(true);
    try {
      setV(await fn());
      setMsg({ text: done, err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setMsg({ text: "URL をコピーしました", err: false });
    } catch {
      setMsg({ text: "コピーできませんでした。URL を長押し（右クリック）してコピーしてください", err: true });
    }
  };
  const reissue = () => {
    if (!confirm("URL を発行し直しますか？\n前の URL は使えなくなります。カレンダーには新しい URL を登録し直してください。")) return;
    void run(api.myPage.issueCalendar, "新しい URL を発行しました。カレンダーに登録し直してください");
  };
  const stop = () => {
    if (!confirm("カレンダーへの取り込みを止めますか？\nいまの URL は使えなくなります（カレンダーに残った予定は、カレンダーのアプリで購読を外すと消えます）。")) return;
    void run(api.myPage.stopCalendar, "取り込みを止めました");
  };

  return (
    <Card>
      <h3 className="mb-1 font-bold">カレンダーに取り込む</h3>
      <p className="mb-3 text-sm text-slate-600">
        自分の授業（リフレクション・特別授業）を、Google カレンダーや iPhone のカレンダーに自動で表示できます。日程の変更・欠席・取消も反映されます（反映まで数時間〜1日ほどかかることがあります。急な変更はメール・LINE のお知らせを見てください）。
      </p>
      {msg && (
        <div className="mb-3">
          <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>
        </div>
      )}
      {!url ? (
        <SmallButton disabled={busy} onClick={() => void run(api.myPage.issueCalendar, "URL を発行しました")}>
          URL を発行する
        </SmallButton>
      ) : (
        <div className="space-y-3 text-sm">
          <div className="break-all select-all rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs">{url}</div>
          <p className="text-xs text-red-600">
            この URL を知っている人は、だれでもあなたの授業の予定を見られます。ほかの人に教えないでください。{role === "TEACHER" && "予定には生徒の名前が入ります。"}
          </p>
          <div className="flex flex-wrap gap-2">
            <SmallButton onClick={copy}>URL をコピー</SmallButton>
            <a
              href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-sky-700"
            >
              Google カレンダーに追加
            </a>
            <a href={webcal} className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">
              iPhone・Mac のカレンダーに追加
            </a>
          </div>
          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer font-semibold">追加のしかた</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                Google カレンダー: 「Google カレンダーに追加」を押して「追加」。スマホのアプリからは追加できないので、うまくいかないときは PC のブラウザで Google カレンダーを開き、「他のカレンダー」の「＋」→「URL で追加」に、コピーした URL を貼り付けてください。追加した後はスマホのアプリにも出ます
              </li>
              <li>iPhone・Mac: 「iPhone・Mac のカレンダーに追加」を押して「照会」（または「購読」）</li>
              <li>うまく取り込めないときや、URL をほかの人に知られたときは、下の「URL を発行し直す」を押して新しい URL を登録してください</li>
            </ul>
          </details>
          <div className="flex flex-wrap gap-2">
            <SmallButton variant="secondary" disabled={busy} onClick={reissue}>
              URL を発行し直す
            </SmallButton>
            <SmallButton variant="secondary" disabled={busy} onClick={stop}>
              取り込みを止める
            </SmallButton>
          </div>
        </div>
      )}
    </Card>
  );
}
