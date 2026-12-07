import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { formatDateTime } from "../../format";
import { Card, Notice, SmallButton, TextInput } from "../../ui";
import { LineLinkCard } from "../LineLinkCard";
import { LINE_FREE_MONTHLY_LIMIT, type AdminLineView } from "../../../shared/line-types";
import type { SettingsDto } from "../../../shared/admin-types";

/** 塾長: LINE 公式アカウントの設定、自分の連携、生徒・講師の連携の状況 */
export function LineAdminPage() {
  const [v, setV] = useState<AdminLineView | null>(null);
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const load = useCallback(() => {
    api.admin.line().then(setV).catch((e) => setMsg({ text: e.message, err: true }));
    api.admin
      .settings()
      .then((s) => (setSettings(s), setUrl(s.lineFriendUrl)))
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(load, [load]);

  const saveUrl = async () => {
    try {
      const s = await api.admin.saveSettings({ ...settings!, lineFriendUrl: url.trim() });
      setSettings(s);
      setMsg({ text: "友だち追加のURLを保存しました", err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };
  const unlink = async (id: string, name: string) => {
    if (!confirm(`${name}さんの LINE の連携を外しますか？（以後はメールで届きます）`)) return;
    await api.admin.unlinkLine(id);
    load();
  };

  if (!v || !settings) return msg ? <Notice kind="error">{msg.text}</Notice> : null;
  const linked = v.users.filter((u) => u.linked).length;
  return (
    <div className="space-y-4">
      {!v.configured && (
        <Notice kind="error">
          {"LINE が設定されていません。通知はすべてメールで送ります。\nLINE 公式アカウントのチャネルシークレットとチャネルアクセストークン（LINE_CHANNEL_SECRET・LINE_CHANNEL_ACCESS_TOKEN）を、サーバーの環境変数に設定すると使えるようになります（手順は docs/line-setup.md）。"}
        </Notice>
      )}
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      <Card>
        <h3 className="mb-1 font-bold">友だち追加のURL</h3>
        <p className="mb-3 text-sm text-slate-600">
          LINE Official Account Manager の「友だち追加ガイド」にあるURL（https://lin.ee/… など）。生徒・講師の連携の案内に出ます。
        </p>
        <div className="flex flex-wrap gap-2">
          <TextInput className="min-w-72 flex-1" placeholder="https://lin.ee/xxxxxxx" value={url} onChange={(e) => setUrl(e.target.value)} />
          <SmallButton onClick={saveUrl}>保存</SmallButton>
        </div>
      </Card>
      <Card>
        <h3 className="mb-1 font-bold">今月 LINE で送った通数</h3>
        <p className="text-2xl font-bold">
          {v.sentThisMonth}
          <span className="ml-1 text-base font-normal text-slate-500">/ {LINE_FREE_MONTHLY_LIMIT}通（無料プランの上限）</span>
        </p>
        <p className="mt-1 text-xs text-slate-500">上限を超えて LINE で送れなかった通知は、メールで送り直します。</p>
      </Card>
      <LineLinkCard role="ADMIN" />
      <Card>
        <h3 className="mb-3 font-bold">
          生徒・講師の連携（{linked} / {v.users.length}人）
        </h3>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-2">コード</th>
              <th>名前</th>
              <th>LINE</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {v.users.map((u) => (
              <tr key={u.id} className="border-b border-slate-100 last:border-0">
                <td className="py-2">{u.loginCode}</td>
                <td>
                  {u.name}
                  <span className="ml-1 text-xs text-slate-400">{u.role === "STUDENT" ? "生徒" : "講師"}</span>
                </td>
                <td>{u.linked ? <span className="text-emerald-700">連携済み{u.linkedAt && `（${formatDateTime(u.linkedAt)}）`}</span> : <span className="text-slate-400">未連携（メール）</span>}</td>
                <td className="text-right">
                  {u.linked && (
                    <button className="text-xs text-red-700 underline" onClick={() => unlink(u.id, u.name)}>
                      外す
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
