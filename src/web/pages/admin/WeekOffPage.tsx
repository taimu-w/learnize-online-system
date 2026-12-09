/**
 * 管理者: 今週休みの生徒・講師
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { Card, Notice, SmallButton } from "../../ui";
import type { AdminUserRow } from "../../../shared/admin-types";
import { addDays } from "../../../shared/time";

function weekLabel(weekStart: string) {
  const fmt = (k: string) => `${Number(k.slice(5, 7))}月${Number(k.slice(8, 10))}日`;
  return `${fmt(weekStart)}（月）〜 ${fmt(addDays(weekStart, 6))}（日）の週`;
}

/** 今週休みの生徒・講師（催促と未提出の連絡を送らない） */
export function WeekOffPage() {
  const [week, setWeek] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);

  const load = useCallback((w?: string) => {
    api.admin
      .weekOffs(w)
      .then((dto) => {
        setWeek(dto.weekStart);
        setSelected(new Set(dto.userIds));
      })
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(() => {
    load();
    api.admin.users().then(setUsers);
  }, [load]);

  if (!week) return null;

  async function save() {
    try {
      await api.admin.saveWeekOffs({ weekStart: week!, userIds: [...selected] });
      setMsg({ text: "保存しました", err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  }

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  return (
    <Card>
      <h3 className="mb-1 font-bold">今週休み</h3>
      <p className="mb-4 text-sm text-slate-600">チェックを付けた人には、その週の提出の催促と未提出の連絡を送りません。</p>
      <div className="mb-4 flex items-center gap-3">
        <SmallButton variant="secondary" onClick={() => { setMsg(null); load(addDays(week, -7)); }}>
          ← 前の週
        </SmallButton>
        <span className="font-medium">{weekLabel(week)}</span>
        <SmallButton variant="secondary" onClick={() => { setMsg(null); load(addDays(week, 7)); }}>
          次の週 →
        </SmallButton>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        {(["STUDENT", "TEACHER"] as const).map((role) => (
          <div key={role}>
            <h4 className="mb-2 text-sm font-semibold text-slate-500">{role === "STUDENT" ? "生徒" : "講師"}</h4>
            <div className="space-y-1">
              {users
                .filter((u) => u.role === role)
                .map((u) => (
                  <label key={u.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={selected.has(u.id)} onChange={() => toggle(u.id)} />
                    <span className="font-mono text-slate-500">{u.loginCode}</span>
                    {u.familyName} {u.givenName}
                  </label>
                ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 space-y-3">
        {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
        <SmallButton onClick={save}>保存</SmallButton>
      </div>
    </Card>
  );
}
