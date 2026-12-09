/**
 * チャットの相手を選ぶ部品（名前で探す）と、役割の印
 */
import { useEffect, useState } from "react";
import { api } from "../api";
import { Notice, SmallButton } from "../ui";
import { ROLE_LABEL } from "../../shared/roles";
import { type ChatPerson } from "../../shared/chat-types";

/** チャットできる人の一覧を読み込む */
export function usePeople() {
  const [people, setPeople] = useState<ChatPerson[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.chat
      .contacts()
      .then((r) => setPeople(r.people))
      .catch((e) => setError(e.message));
  }, []);
  return { people, error };
}

export function PersonPicker({ onPick, onCancel }: { onPick: (p: ChatPerson) => void; onCancel: () => void }) {
  const { people, error } = usePeople();
  const [q, setQ] = useState("");
  const shown = (people ?? []).filter((p) => p.name.replace(/\s/g, "").includes(q.replace(/\s/g, "")));
  return (
    <div className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <div className="flex items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="名前で探す"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-base"
        />
        <SmallButton variant="secondary" onClick={onCancel}>
          閉じる
        </SmallButton>
      </div>
      <Notice kind="error">{error}</Notice>
      <ul className="max-h-72 overflow-y-auto">
        {shown.map((p) => (
          <li key={p.id}>
            <button onClick={() => onPick(p)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50">
              <RoleChip role={p.role} />
              {p.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function RoleChip({ role }: { role: ChatPerson["role"] }) {
  const color = role === "ADMIN" ? "bg-amber-100 text-amber-800" : role === "TEACHER" ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800";
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${color}`}>{ROLE_LABEL[role]}</span>;
}
