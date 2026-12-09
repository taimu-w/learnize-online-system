/**
 * 管理者: 教科（追加・名前・並び順・自動調整の対象か）
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { Card, Notice, SmallButton, TextInput } from "../../ui";
import type { SubjectRow } from "../../../shared/admin-types";

export function SubjectsPage() {
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const load = useCallback(() => {
    api.admin.subjects().then(setSubjects).catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(load, [load]);

  async function add() {
    try {
      await api.admin.createSubject(name, false);
      setMsg({ text: `「${name}」を追加しました`, err: false });
      setName("");
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  }

  async function toggleAuto(s: SubjectRow) {
    try {
      await api.admin.updateSubject(s.id, s.name, !s.autoSchedule);
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  }

  async function remove(s: SubjectRow) {
    if (!confirm(`教科「${s.name}」を削除しますか？\n\nこの教科の担当・希望回数・授業の記録もすべて消えます。元に戻せません。`)) return;
    try {
      await api.admin.deleteSubject(s.id);
      setMsg({ text: `「${s.name}」を削除しました`, err: false });
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  }

  return (
    <Card>
      <h3 className="mb-1 font-bold">教科</h3>
      <p className="mb-4 text-sm text-slate-600">
        「自動調整」がオンの教科は、生徒が希望回数を入力し、自動調整で授業を組みます。オフの教科は、管理者が必要なときに手動で授業を追加します。
      </p>
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      <ul className="my-4 divide-y divide-slate-100">
        {subjects.map((s) => (
          <li key={s.id} className="flex items-center justify-between py-2 text-sm">
            <span className="font-medium">{s.name}</span>
            <span className="flex items-center gap-6">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={s.autoSchedule} onChange={() => toggleAuto(s)} />
                自動調整
              </label>
              <button className="text-red-600 underline" onClick={() => remove(s)}>
                削除
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <TextInput placeholder="教科名（例: 国語）" value={name} onChange={(e) => setName(e.target.value)} />
        <SmallButton disabled={!name.trim()} onClick={add}>
          教科を追加（手動）
        </SmallButton>
      </div>
    </Card>
  );
}
