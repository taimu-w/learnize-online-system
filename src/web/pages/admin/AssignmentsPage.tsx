/**
 * 管理者: 担当講師（生徒 × 教科 → 講師）
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { Card, Notice } from "../../ui";
import type { AssignmentsDto } from "../../../shared/admin-types";

/** 生徒ごと・教科ごとの担当講師。チェックを付けた講師が担当（複数可）。何もなければ「受講なし」 */
export function AssignmentsPage() {
  const [dto, setDto] = useState<AssignmentsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin.assignments().then(setDto).catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  if (!dto) return error ? <Notice kind="error">{error}</Notice> : null;

  async function toggle(studentId: string, subjectId: string, teacherId: string) {
    const current = dto!.assignments[studentId]?.[subjectId] ?? [];
    const next = current.includes(teacherId) ? current.filter((t) => t !== teacherId) : [...current, teacherId];
    const key = `${studentId}/${subjectId}`;
    const apply = (teacherIds: string[]) =>
      setDto((d) => {
        if (!d) return d;
        const a = { ...d.assignments, [studentId]: { ...d.assignments[studentId], [subjectId]: teacherIds } };
        return { ...d, assignments: a };
      });
    // 先に画面を変え、保存に失敗したら元に戻す
    apply(next);
    setSaving(key);
    try {
      await api.admin.setAssignment(studentId, subjectId, next);
    } catch (e) {
      apply(current);
      setError(`保存できませんでした: ${(e as Error).message}`);
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card>
      <h3 className="mb-1 font-bold">担当講師</h3>
      <p className="mb-4 text-sm text-slate-600">
        生徒ごと・教科ごとに担当する講師にチェックを付けます（複数可。チェックを付けるとすぐ保存されます）。チェックがない教科は「受講なし」です。
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {dto.teachers.length === 0 && <Notice>講師がまだ登録されていません。</Notice>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-2">生徒</th>
              {dto.subjects.map((s) => (
                <th key={s.id} className="px-2">
                  {s.name}
                  {!s.autoSchedule && <span className="ml-1 font-normal text-slate-400">（手動）</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dto.students.map((st) => (
              <tr key={st.id} className="border-b border-slate-100 align-top last:border-0">
                <td className="py-2 whitespace-nowrap">
                  <span className="mr-2 font-mono text-slate-500">{st.loginCode}</span>
                  {st.name}
                  {st.grade && <span className="ml-2 text-xs text-slate-400">{st.grade}</span>}
                </td>
                {dto.subjects.map((sub) => {
                  const selected = dto.assignments[st.id]?.[sub.id] ?? [];
                  return (
                    <td key={sub.id} className="px-2 py-2">
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {dto.teachers.map((t) => (
                          <label key={t.id} className="flex items-center gap-1 whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={selected.includes(t.id)}
                              disabled={saving === `${st.id}/${sub.id}`}
                              onChange={() => toggle(st.id, sub.id, t.id)}
                            />
                            {t.name}
                          </label>
                        ))}
                      </div>
                      {selected.length === 0 && <span className="text-xs text-slate-400">受講なし</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
