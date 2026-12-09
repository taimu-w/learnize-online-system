/**
 * 管理者: グループのチャットを作る・直す（名前とメンバー）
 */
import { useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { Notice, SmallButton } from "../ui";
import { CHAT_GROUP_NAME_MAX_LENGTH, type ChatPerson, type ChatRoomSummary } from "../../shared/chat-types";
import { RoleChip, usePeople } from "./PersonPicker";

/** 管理者: グループを作る・直す */
export function GroupEditor({
  room,
  onSaved,
  onCancel,
}: {
  room?: ChatRoomSummary;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const { me } = useAuth();
  const { people, error: loadError } = usePeople();
  const [name, setName] = useState(room?.title ?? "");
  const [selected, setSelected] = useState<Set<string>>(() => new Set(room ? room.members.map((m) => m.id) : me ? [me.id] : []));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const everyone: ChatPerson[] = me ? [{ id: me.id, name: "自分（管理者）", role: me.role }, ...(people ?? [])] : (people ?? []);
  const selectRole = (role: ChatPerson["role"]) =>
    setSelected((s) => new Set([...s, ...(people ?? []).filter((p) => p.role === role).map((p) => p.id)]));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const input = { name, memberIds: [...selected] };
      if (room) {
        await api.chat.updateGroup(room.id, input);
        onSaved(room.id);
      } else {
        onSaved((await api.chat.createGroup(input)).roomId);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <h3 className="font-semibold">{room ? "グループを編集" : "グループを作る"}</h3>
      <input
        value={name}
        maxLength={CHAT_GROUP_NAME_MAX_LENGTH}
        onChange={(e) => setName(e.target.value)}
        placeholder="グループの名前（例: 講師の連絡）"
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
      />
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="text-slate-500">まとめて選ぶ:</span>
        <button className="text-sky-700 underline" onClick={() => selectRole("TEACHER")}>
          講師全員
        </button>
        <button className="text-sky-700 underline" onClick={() => selectRole("STUDENT")}>
          生徒全員
        </button>
        <button className="text-sky-700 underline" onClick={() => setSelected(new Set())}>
          選択を外す
        </button>
      </div>
      <Notice kind="error">{loadError}</Notice>
      <ul className="max-h-64 overflow-y-auto rounded-lg ring-1 ring-slate-100">
        {everyone.map((p) => (
          <li key={p.id}>
            <label className="flex items-center gap-2 px-3 py-1.5 hover:bg-slate-50">
              <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
              <RoleChip role={p.role} />
              {p.name}
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">
        {selected.size}人を選択中。{room ? "外した人はこのグループを読めなくなります。新しく入れた人は、前の発言も読めます。" : ""}
      </p>
      <Notice kind="error">{error}</Notice>
      <div className="flex gap-2">
        <SmallButton onClick={save} disabled={busy}>
          {room ? "保存" : "作る"}
        </SmallButton>
        <SmallButton variant="secondary" onClick={onCancel}>
          やめる
        </SmallButton>
      </div>
    </div>
  );
}
