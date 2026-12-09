/**
 * 管理者: 生徒・講師の一覧・追加・変更・削除・ロックの解除
 */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../../api";
import { Card, Notice, SmallButton, TextInput } from "../../ui";
import type { AdminUserRow, UserInput } from "../../../shared/admin-types";
import { formatBirthDate } from "../../../shared/birthdate";
import { useAuth } from "../../auth";

type Role = AdminUserRow["role"];
type TextKey = Exclude<keyof UserInput, "isAdmin" | "isHead">;
const EMPTY: UserInput = { loginCode: "", familyName: "", givenName: "", familyNameKana: "", givenNameKana: "", email: "", birthDate: "", track: "", school: "", grade: "", firstChoiceSchool: "", secondChoiceSchool: "", club: "", goal: "" };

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
    // 新しく追加するときは名前・ふりがな・IDだけ。生年月日とメールアドレスは本人が初回ログインで登録する
    ...(isNew
      ? []
      : ([
          ["email", "メールアドレス（空なら本人が次のログインで登録する）"],
          ["birthDate", "生年月日（空なら本人が初回登録で入れる）"],
        ] as [TextKey, string][])),
    ...(role === "STUDENT" && !isNew
      ? ([
          ["track", "文理選択"],
          ["school", "学校"],
          ["grade", "学年（例: 高校1年、既卒生）"],
          ["firstChoiceSchool", "第1志望校"],
          ["secondChoiceSchool", "第2志望校"],
          ["club", "部活"],
          ["goal", "目標"],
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
              type={k === "birthDate" ? "date" : undefined}
            />
          </label>
        ))}
      </div>
      {isNew && (
        <p className="text-xs text-slate-500">
          登録したら、本人にIDを伝えてください。本人が初回ログインで、ひらがなの名前を確かめて生年月日を登録し、続けてメールアドレスを確認コードで登録します。{role === "STUDENT" ? "学校・学年などは、あとで「編集」か本人のマイページで入れられます。" : ""}
        </p>
      )}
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

  async function unlock(u: AdminUserRow) {
    await api.admin.unlockUser(u.id);
    notify(`${name(u)} のロックを解除しました`);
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
          新しく入塾した生徒は「＋ 生徒を1人登録」から登録します（名前・ふりがな・IDだけ。CSV取り込みはシステム管理者が使う移行用です）。IDには今の最大の番号の次が入ります（変えても構いません）。
        </p>
      )}
      {role === "TEACHER" && (
        <p className="mb-3 text-xs text-slate-500">
          「管理者」の講師は管理画面も使えます（授業・シフトの提出はほかの講師と同じ。生徒には誰が管理者かは見えません）。編集から付け外しできます。「塾長」は管理者のトップで、「曜日・時間・締め切り」で選びます（塾長への通知の宛先）。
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
      <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
            <th className="py-2">ID</th>
            <th>名前</th>
            <th>ふりがな</th>
            {role === "STUDENT" && <th>学年・学校・文理（志望校・部活・目標）</th>}
            <th>生年月日</th>
            <th>メール</th>
            <th>状態</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((u) =>
            editing === u.id ? (
              <tr key={u.id}>
                <td colSpan={8} className="py-2">
                  <UserForm role={role} initial={{ ...u, birthDate: u.birthDate ?? "" }} isNew={false} isSelf={u.id === me?.id} onSubmit={(v) => save(u, v)} onCancel={() => setEditing(null)} />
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
                  <td className="text-slate-600">
                    {[u.grade, u.school, u.track].filter(Boolean).join("・")}
                    {(u.firstChoiceSchool || u.secondChoiceSchool || u.club || u.goal) && (
                      <div className="mt-0.5 text-xs text-slate-500">
                        {[
                          u.firstChoiceSchool && `第1志望: ${u.firstChoiceSchool}`,
                          u.secondChoiceSchool && `第2志望: ${u.secondChoiceSchool}`,
                          u.club && `部活: ${u.club}`,
                        ]
                          .filter(Boolean)
                          .join(" / ")}
                        {u.goal && <div className="line-clamp-2 whitespace-pre-line" title={u.goal}>目標: {u.goal}</div>}
                      </div>
                    )}
                  </td>
                )}
                <td className="whitespace-nowrap text-slate-600">
                  {u.birthDate ? formatBirthDate(u.birthDate) : <span className="text-slate-400">未登録（初回登録前）</span>}
                </td>
                <td className="text-slate-600">{u.email || <span className="text-amber-600">未設定</span>}</td>
                <td className="whitespace-nowrap">
                  {u.locked ? <span className="text-red-600">ロック中</span> : u.registered ? "ログイン済み" : <span className="text-slate-400">未ログイン</span>}
                </td>
                <td className="space-x-3 whitespace-nowrap text-right">
                  <button className="text-sky-700 underline" onClick={() => setEditing(u.id)}>
                    編集
                  </button>
                  {u.locked && (
                    <button className="text-sky-700 underline" onClick={() => unlock(u)}>
                      ロック解除
                    </button>
                  )}
                  {u.id !== me?.id && (
                    <button className="text-red-600 underline" onClick={() => remove(u)}>
                      削除
                    </button>
                  )}
                </td>
              </tr>
            ),
          )}
          {users.length === 0 && (
            <tr>
              <td colSpan={8} className="py-4 text-center text-slate-400">
                まだ登録されていません。「＋ {label}を1人登録」から登録できます
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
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
