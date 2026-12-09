/**
 * 自動調整の結果が「守るべきルール」（同じ時間に同じ人が2つ入らない、担当の講師だけ、など）を満たしているかを確かめる。
 * 仕様は docs/spec/05-auto-scheduler.md
 */
import type { ScheduledLesson, SchedulerInput } from "./types.js";

/**
 * 「必ず守る」ルールの違反を探す。自動調整の結果の確認（テスト）と、
 * 管理者が手で直した結果の確認に使う。違反がなければ空の配列。
 */
export function checkHardRules(input: SchedulerInput, lessons: ScheduledLesson[]): string[] {
  const errors: string[] = [];
  const all = [...(input.existing ?? []), ...lessons];
  const slotById = new Map(input.slots.map((s) => [s.id, s]));
  const teacher = new Map(input.teachers.map((t) => [t.id, new Map(t.slots.map((s) => [s.slotId, s]))]));
  const student = new Map(input.students.map((s) => [s.id, s]));

  for (const l of lessons) {
    const where = `${l.studentId}/${l.subjectId}/${l.teacherId}@${l.slotId}`;
    if (!slotById.has(l.slotId)) errors.push(`枠がない: ${where}`);
    const st = student.get(l.studentId);
    const req = st?.requests.find((r) => r.subjectId === l.subjectId);
    if (!st || !req) {
      errors.push(`対象外の生徒・教科: ${where}`);
      continue;
    }
    if (!req.teacherIds.includes(l.teacherId)) errors.push(`担当講師ではない: ${where}`);
    if (!st.availableSlotIds.includes(l.slotId)) errors.push(`生徒が行けない枠: ${where}`);
    const ts = teacher.get(l.teacherId)?.get(l.slotId);
    if (!ts) errors.push(`講師が出していない枠: ${where}`);
    else {
      const listed = ts.studentIds.includes(l.studentId);
      if ((ts.studentFilter === "ONLY" && !listed) || (ts.studentFilter === "EXCEPT" && listed))
        errors.push(`講師の生徒指定に合わない: ${where}`);
    }
    if (req.count <= 0) errors.push(`希望回数0回の教科: ${where}`);
  }

  const countBy = (keyOf: (l: ScheduledLesson) => string) => {
    const m = new Map<string, number>();
    for (const l of all) m.set(keyOf(l), (m.get(keyOf(l)) ?? 0) + 1);
    return m;
  };
  for (const [k, n] of countBy((l) => `${l.teacherId}|${l.slotId}`)) if (n > 1) errors.push(`講師の重複: ${k}`);
  for (const [k, n] of countBy((l) => `${l.studentId}|${l.slotId}`)) if (n > 1) errors.push(`生徒の重複: ${k}`);
  for (const [k, n] of countBy((l) => `${l.studentId}|${l.subjectId}|${slotById.get(l.slotId)?.dateKey}`))
    if (n > 1) errors.push(`同じ日に同じ教科が2回: ${k}`);
  for (const [k, n] of countBy((l) => l.slotId)) if (n > input.maxParallel) errors.push(`同時に${n}部屋: ${k}`);
  for (const [k, n] of countBy((l) => `${l.studentId}|${l.subjectId}`)) {
    const [sid, subj] = k.split("|");
    const req = student.get(sid!)?.requests.find((r) => r.subjectId === subj);
    const limit = Math.min(req?.count ?? 0, input.maxWeeklyPerSubject);
    if (req && n > limit) errors.push(`希望回数（上限）を超えた: ${k} ${n}/${limit}`);
  }
  return errors;
}
