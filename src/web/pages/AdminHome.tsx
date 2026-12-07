import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Card } from "../ui";
import { ROLE_LABEL } from "../../shared/roles";

type Users = Awaited<ReturnType<typeof api.adminUsers>>;

export function AdminHome() {
  const [users, setUsers] = useState<Users>([]);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    api.adminUsers().then(setUsers).catch((e) => setMessage(e.message));
  }, []);
  useEffect(load, [load]);

  async function reset(u: Users[number]) {
    const name = `${u.familyName} ${u.givenName}`;
    if (!confirm(`${name}（${u.loginCode}）のパスワードをリセットしますか？\n本人はひらがなの名前の照合からやり直します。`)) return;
    await api.resetPassword(u.id);
    setMessage(`${name} のパスワードをリセットしました`);
    load();
  }

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-bold">塾長の管理画面</h2>
      {message && <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">{message}</p>}
      <Card>
        <h3 className="mb-3 font-bold">生徒・講師（パスワードのリセット）</h3>
        <p className="mb-3 text-xs text-slate-500">登録・CSV取り込み・担当・設定は次の段階で作ります。</p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-2">役割</th>
              <th>コード</th>
              <th>名前</th>
              <th>状態</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-slate-100 last:border-0">
                <td className="py-2">{ROLE_LABEL[u.role]}</td>
                <td>{u.loginCode}</td>
                <td>
                  {u.familyName} {u.givenName}
                </td>
                <td>
                  {u.locked ? (
                    <span className="text-red-600">ロック中</span>
                  ) : u.registered ? (
                    "登録済み"
                  ) : (
                    <span className="text-slate-400">未登録</span>
                  )}
                </td>
                <td className="text-right">
                  <button onClick={() => reset(u)} className="text-sky-700 underline">
                    パスワードをリセット
                  </button>
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 text-center text-slate-400">
                  まだ登録されていません
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
