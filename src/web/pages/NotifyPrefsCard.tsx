/**
 * 通知の受け取り方（生徒・講師が自分で決める）。種類ごとにメール・LINE を ON・OFF（押すとすぐ保存）
 */
import { useEffect, useState } from "react";
import { api } from "../api";
import { Card, Notice } from "../ui";
import type { ChannelPref, MyNotifyPrefsView, NotifyGroup } from "../../shared/notify-prefs";

export function NotifyPrefsCard() {
  const [v, setV] = useState<MyNotifyPrefsView | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.myPage.notifyPrefs().then(setV).catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  if (!v) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-slate-500">読み込み中…</p>;

  async function save(key: NotifyGroup | null, pref?: ChannelPref) {
    setBusy(true);
    try {
      setV(key && pref ? await api.myPage.saveNotifyPrefs({ [key]: pref }) : await api.myPage.saveNotifyPrefs({}, true));
      setMsg({ text: "保存しました", err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h3 className="mb-1 font-bold">通知の受け取り方</h3>
      <p className="mb-3 text-sm text-slate-600">お知らせごとに、受け取り方を選べます。LINE で届くお知らせはメールに変えられます（両方・どちらも受け取らない、もできます）。「—」のお知らせはメールだけです。</p>
      {!v.lineLinked && (
        <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {v.lineConfigured ? "LINE と連携していないあいだは、LINE を ON にしたお知らせもメールで届きます。" : "LINE は準備中です。LINE を ON にしたお知らせは、いまはメールで届きます。"}
        </p>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="py-2 font-normal">お知らせ</th>
            <th className="w-14 py-2 text-center font-normal">メール</th>
            <th className="w-14 py-2 text-center font-normal">LINE</th>
          </tr>
        </thead>
        <tbody>
          {v.rows.map((r) => (
            <tr key={r.key} className="border-b border-slate-100 last:border-0">
              <td className="py-2">
                {r.label}
                {!r.email && !r.line && <div className="text-xs text-red-600">受け取りません</div>}
              </td>
              <td className="py-2 text-center">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  aria-label={`${r.label}（メール）`}
                  disabled={busy}
                  checked={r.email}
                  onChange={(e) => save(r.key, { email: e.target.checked, line: r.line })}
                />
              </td>
              <td className="py-2 text-center">
                {r.lineAllowed ? (
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    aria-label={`${r.label}（LINE）`}
                    disabled={busy}
                    checked={r.line}
                    onChange={(e) => save(r.key, { email: r.email, line: e.target.checked })}
                  />
                ) : (
                  <span className="text-xs text-slate-400" title="このお知らせはメールだけです">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {v.rows.some((r) => r.changed) && (
        <button type="button" className="mt-3 text-xs text-sky-700 underline" disabled={busy} onClick={() => save(null)}>
          はじめの設定に戻す
        </button>
      )}
      {msg && (
        <div className="mt-3">
          <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>
        </div>
      )}
    </Card>
  );
}
