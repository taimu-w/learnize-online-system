/**
 * 生徒の提出の画面に出す枠（担当の講師がシフトを出した枠だけを見せる）。自動調整でも同じ考え方を使う
 */
import type { Db } from "../db.js";

/**
 * 生徒に見せる枠（＝生徒が選べる枠）を求める。
 * - 自動調整の対象の教科で、その生徒の担当講師の枠
 * - 講師がシフトを提出していること（未提出の講師は「空き枠なし」）
 * - 管理者が「今週休み」にした講師は除く
 * - 講師の生徒指定（この生徒のみ／この生徒以外）に合うこと
 * 戻り値: 枠（startAt ISO）→ その枠を出している講師IDの集合
 * 自動調整でも同じ考え方を使う。
 */
export async function visibleSlotsForStudent(db: Db, weekId: string | undefined, studentId: string) {
  const result = new Map<string, Set<string>>();
  if (!weekId) return result;
  const assignments = await db.assignment.findMany({
    where: { studentId, subject: { autoSchedule: true } },
    select: { teacherId: true },
  });
  const teacherIds = [...new Set(assignments.map((a) => a.teacherId))];
  if (teacherIds.length === 0) return result;

  const offs = await db.weekOff.findMany({ where: { weekId, userId: { in: teacherIds } } });
  const offIds = new Set(offs.map((o) => o.userId));
  const submissions = await db.teacherSubmission.findMany({
    where: { weekId, teacherId: { in: teacherIds.filter((t) => !offIds.has(t)) }, submittedAt: { not: null } },
    include: { slots: { include: { students: true } } },
  });
  for (const sub of submissions) {
    for (const slot of sub.slots) {
      const listed = slot.students.some((s) => s.studentId === studentId);
      const ok = slot.studentFilter === "ALL" || (slot.studentFilter === "ONLY" ? listed : !listed);
      if (!ok) continue;
      const key = slot.startAt.toISOString();
      if (!result.has(key)) result.set(key, new Set());
      result.get(key)!.add(sub.teacherId);
    }
  }
  return result;
}
