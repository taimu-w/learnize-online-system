import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../../api";
import { Card, Notice, SmallButton, TextInput } from "../../ui";
import type { AdminUserRow, UserInput } from "../../../shared/admin-types";
import { useAuth } from "../../auth";

type Role = AdminUserRow["role"];
type TextKey = Exclude<keyof UserInput, "isAdmin" | "isHead">;
const EMPTY: UserInput = { loginCode: "", familyName: "", givenName: "", familyNameKana: "", givenNameKana: "", email: "", track: "", school: "", grade: "" };

function UserForm({
  role,
  initial,
  isNew,
  isSelf = false,
  onSubmit,
  onCancel,
}: {
  role: Role;
  initial: UserInput;
  isNew: boolean;
  isSelf?: boolean;
  onSubmit: (input: UserInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (k: TextKey) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const fields: [TextKey, string][] = [
    ["loginCode", `ID（${role === "STUDENT" ? "2" : "3"}桁）`],
    ["familyName", "姓"],
    ["givenName", "名"],
    ["familyNameKana", "ふりがな（みょうじ）"],
    ["givenNameKana", "ふりがな（なまえ）"],
    ["email", "メールアドレス"],
    ...(role === "STUDENT"
      ? ([
          ["track", "文理選択"],
          ["school", "学校"],
          ["grade", "学年（例: 高校1年、既卒生）"],
        ] as [TextKey, string][])
      : []),
  ];
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onSubmit(v);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg bg-slate-50 p-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {fields.map(([k, label]) => (
          <label key={k} className="block text-xs text-slate-600">
            {label}
            <TextInput
              className="mt-1 w-full"
              value={v[k] ?? ""}
              onChange={set(k)}
              disabled={k === "loginCode" && !isNew}
              inputMode={k === "loginCode" ? "numeric" : undefined}
            />
          </label>
        ))}
      </div>
      {role === "TEACHER" && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={v.isAdmin ?? false}
            disabled={(isSelf || !!initial.isHead) && (initial.isAdmin ?? false)}
            onChange={(e) => setV({ ...v, isAdmin: e.target.checked })}
          />
          <span>
            管理者権限
            <span className="block text-xs text-slate-500">
              管理画面（日程調整・確定、生徒・講師の登録、設定など）を使えます。授業やシフトの提出はほかの講師と同じです
              {isSelf && (initial.isAdmin ?? false) ? "。自分の権限は外せません" : ""}
              {initial.isHead ? "。塾長の権限は、塾長をほかの講師に変えてから外せます" : ""}
            </span>
          </span>
        </label>
      )}
      <div className="flex gap-2">
        <SmallButton type="submit" disabled={busy}>
          {isNew ? "登録する" : "保存する"}
        </SmallButton>
        <SmallButton type="button" variant="secondary" onClick={onCancel}>
          やめる
        </SmallButton>
      </div>
    </form>
  );
}

/** 新しく登録するときのIDの候補（いま使われている最大のIDの次） */
function nextCode(role: Role, users: AdminUserRow[]): string {
  const digits = role === "STUDENT" ? 2 : 3;
  const max = Math.max(role === "STUDENT" ? 0 : 100, ...users.map((u) => Number(u.loginCode)));
  const next = max + 1;
  return String(next).length > digits ? "" : String(next).padStart(digits, "0");
}

function Section({ role, users, reload, notify }: { role: Role; users: AdminUserRow[]; reload: () => void; notify: (m: string, err?: boolean) => void }) {
  const { me } = useAuth();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const label = role === "STUDENT" ? "生徒" : "講師";
  const name = (u: AdminUserRow) => `${u.familyName} ${u.givenName}`;

  async function save(u: AdminUserRow | null, input: UserInput) {
    try {
      if (u) await api.admin.updateUser(u.id, input);
      else await api.admin.createUser(role, input);
      notify(u ? `${input.familyName} ${input.givenName} を保存しました` : `${input.familyName} ${input.givenName} を登録しました`);
      setEditing(null);
      reload();
    } catch (e) {
      notify((e as Error).message, true);
    }
  }

  async function reset(u: AdminUserRow) {
    if (!confirm(`${name(u)}（${u.loginCode}）のパスワードをリセットしますか？\n本人はひらがなの名前の照合からやり直します。`)) return;
    try {
      await api.admin.resetPassword(u.id);
    } catch (e) {
      notify((e as Error).message, true);
      return;
    }
    notify(`${name(u)} のパスワードをリセットしました`);
    reload();
  }

  async function remove(u: AdminUserRow) {
    if (
      !confirm(
        `${label}「${name(u)}」（${u.loginCode}）を削除しますか？\n\nこの${label}の担当・提出・授業などの記録もすべて消えます。元に戻せません。`,
      )
    )
      return;
    try {
      await api.admin.deleteUser(u.id);
    } catch (e) {
      notify((e as Error).message, true);
      return;
    }
    notify(`${name(u)} を削除しました`);
    reload();
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="font-bold">
          {label}（{users.length}人）
        </h3>
        <SmallButton variant="secondary" onClick={() => setEditing("new")}>
          ＋ {label}を1人登録
        </SmallButton>
      </div>
      {role === "STUDENT" && (
        <p className="mb-3 text-xs text-slate-500">
          新しく入塾した生徒は「＋ 生徒を1人登録」から登録します（CSV取り込みは旧システムからの移行用です）。IDには今の最大の番号の次が入ります（変えても構いません）。
        </p>
      )}
      {role === "TEACHER" && (
        <p className="mb-3 text-xs text-slate-500">
          「管理者」の講師は管理画面も使えます（授業・シフトの提出はほかの講師と同じ）。編集から付け外しできます。「塾長」は管理者のトップで、「曜日・時間・締め切り」で選びます（塾長への通知の宛先）。
        </p>
      )}
      {editing === "new" && (
        <UserForm
          role={role}
          initial={{ ...EMPTY, loginCode: nextCode(role, users) }}
          isNew
          onSubmit={(v) => save(null, v)}
          onCancel={() => setEditing(null)}
        />
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="py-2">ID</th>
            <th>名前</th>
            <th>ふりがな</th>
            {role === "STUDENT" && <th>学年・学校・文理</th>}
            <th>メール</th>
            <th>状態</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((u) =>
            editing === u.id ? (
              <tr key={u.id}>
                <td colSpan={7} className="py-2">
                  <UserForm role={role} initial={u} isNew={false} isSelf={u.id === me?.id} onSubmit={(v) => save(u, v)} onCancel={() => setEditing(null)} />
                </td>
              </tr>
            ) : (
              <tr key={u.id} className="border-b border-slate-100 last:border-0">
                <td className="py-2 font-mono">{u.loginCode}</td>
                <td>
                  {name(u)}
                  {u.isHead && <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-800">塾長</span>}
                  {u.isAdmin && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">管理者</span>}
                </td>
                <td className="text-slate-500">
                  {u.familyNameKana} {u.givenNameKana}
                </td>
                {role === "STUDENT" && (
                  <td className="text-slate-600">{[u.grade, u.school, u.track].filter(Boolean).join("・")}</td>
                )}
                <td className="text-slate-600">{u.email || <span className="text-amber-600">未設定</span>}</td>
                <td>
                  {u.locked ? <span className="text-red-600">ロック中</span> : u.registered ? "登録済み" : <span className="text-slate-400">未登録</span>}
                </td>
                <td className="space-x-3 whitespace-nowrap text-right">
                  <button className="text-sky-700 underline" onClick={() => setEditing(u.id)}>
                    編集
                  </button>
                  {u.id !== me?.id && (
                    <>
                      <button className="text-sky-700 underline" onClick={() => reset(u)}>
                        パスワードをリセット
                      </button>
                      <button className="text-red-600 underline" onClick={() => remove(u)}>
                        削除
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ),
          )}
          {users.length === 0 && (
            <tr>
              <td colSpan={7} className="py-4 text-center text-slate-400">
                まだ登録されていません。「CSV取り込み」から取り込めます
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Card>
  );
}

export function UsersPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const load = useCallback(() => {
    api.admin.users().then(setUsers).catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(load, [load]);
  const notify = (text: string, err = false) => setMsg({ text, err });

  return (
    <div className="space-y-4">
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      <Section role="STUDENT" users={users.filter((u) => u.role === "STUDENT")} reload={load} notify={notify} />
      <Section role="TEACHER" users={users.filter((u) => u.role === "TEACHER")} reload={load} notify={notify} />
    </div>
  );
}
