/**
 * 振り返りの画面（生徒・講師・管理者で共通。役割ごとに見られる項目はサーバーが出し分ける）。
 * 1つの授業の振り返り（表示と記入）は src/web/reflections/ReflectionCard.tsx
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Card, Notice, SmallButton } from "../ui";
import type { ReflectionItem, ReflectionListView } from "../../shared/reflection-types";
import type { Role } from "../../shared/roles";

import { ReflectionCard } from "../reflections/ReflectionCard";

type Filters = { studentId: string; subjectId: string; mine: boolean };

/**
 * 振り返り（生徒・講師・管理者で共通の画面）。
 * - 生徒: 自分の授業の振り返りを書く・見る
 * - 講師: 自分の授業の振り返りを書く。ほかの講師の授業の振り返りも見られる
 * - 管理者: すべて見る（書かない）
 */
export function ReflectionsPage({ role }: { role: Role }) {
  const [view, setView] = useState<ReflectionListView | null>(null);
  const [filters, setFilters] = useState<Filters>({ studentId: "", subjectId: "", mine: false });
  const [err, setErr] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(() => {
    setErr("");
    api
      .reflections({ ...filters, admin: role === "ADMIN" })
      .then(setView)
      .catch((e) => setErr(e.message));
  }, [filters]);
  useEffect(load, [load]);

  const more = async () => {
    if (!view?.nextBefore) return;
    setLoadingMore(true);
    try {
      const next = await api.reflections({ ...filters, admin: role === "ADMIN", before: view.nextBefore });
      setView({ ...next, items: [...view.items, ...next.items] });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };

  const replaceItem = (item: ReflectionItem) =>
    setView((v) => (v ? { ...v, items: v.items.map((i) => (i.lessonId === item.lessonId ? item : i)) } : v));

  if (!view) return err ? <Notice kind="error">{err}</Notice> : <p className="text-slate-500">読み込み中…</p>;

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">振り返り</h2>
      {role !== "ADMIN" && (
        <p className="text-sm text-slate-600">
          授業が始まった後に書けます。記入は任意で、あとから直せます。
          {role === "STUDENT" && "「できなかったところ」は次の授業の前に表示されます。"}
          {role === "TEACHER" &&
            "「次回引き継ぎ」は次の授業の前に表示されます。「授業報告」は管理者とあなただけが見られます。授業が長引いたときは、延長時間を入れると勤怠に入ります。"}
        </p>
      )}
      {role !== "STUDENT" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select
            className="rounded-md border border-slate-300 px-2 py-1.5"
            value={filters.studentId}
            onChange={(e) => setFilters({ ...filters, studentId: e.target.value })}
          >
            <option value="">生徒: すべて</option>
            {view.students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            className="rounded-md border border-slate-300 px-2 py-1.5"
            value={filters.subjectId}
            onChange={(e) => setFilters({ ...filters, subjectId: e.target.value })}
          >
            <option value="">教科: すべて</option>
            {view.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {role === "TEACHER" && (
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={filters.mine} onChange={(e) => setFilters({ ...filters, mine: e.target.checked })} />
              自分の授業だけ
            </label>
          )}
        </div>
      )}
      {err && <Notice kind="error">{err}</Notice>}
      {view.items.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">振り返りのある授業はまだありません。</p>
        </Card>
      ) : (
        view.items.map((item) => <ReflectionCard key={item.lessonId} item={item} role={role} onSaved={replaceItem} />)
      )}
      {view.nextBefore && (
        <SmallButton variant="secondary" className="w-full" onClick={more} disabled={loadingMore}>
          もっと前の授業を見る
        </SmallButton>
      )}
    </div>
  );
}
