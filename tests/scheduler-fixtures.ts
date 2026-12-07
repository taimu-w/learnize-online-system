import type { SchedulerInput, SchedulerSlot, SchedulerStudent, SchedulerTeacher } from "../src/scheduler/index.js";

/** 月〜土 × 9枠（17:00〜21:00開始）の枠。id は "曜日-順番"（例: "1-0" は月曜17:00） */
export function weekSlots(days = [1, 2, 3, 4, 5, 6], perDay = 9): SchedulerSlot[] {
  return days.flatMap((d) => Array.from({ length: perDay }, (_, i) => ({ id: `${d}-${i}`, dateKey: `d${d}`, order: i })));
}

export const sid = (d: number, i: number) => `${d}-${i}`;
export const range = (d: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, k) => sid(d, from + k));

export function teacher(id: string, slotIds: string[], opts: { preferred?: string[] } = {}): SchedulerTeacher {
  return {
    id,
    slots: slotIds.map((slotId) => ({
      slotId,
      preferred: opts.preferred?.includes(slotId) ?? false,
      studentFilter: "ALL",
      studentIds: [],
    })),
  };
}

export function student(
  id: string,
  slotIds: string[],
  requests: Record<string, { count: number; teachers: string[] }>,
): SchedulerStudent {
  return {
    id,
    availableSlotIds: slotIds,
    requests: Object.entries(requests).map(([subjectId, r]) => ({ subjectId, count: r.count, teacherIds: r.teachers })),
  };
}

export function input(p: Partial<SchedulerInput> & Pick<SchedulerInput, "teachers" | "students">): SchedulerInput {
  return { slots: weekSlots(), maxParallel: 2, maxWeeklyPerSubject: 3, ...p };
}

/** 再現できる乱数（xorshift） */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  const next = () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x100000000;
  };
  return {
    next,
    int: (n: number) => Math.floor(next() * n),
    pick: <T>(arr: T[]) => arr[Math.floor(next() * arr.length)]!,
    chance: (p: number) => next() < p,
  };
}

/** ランダムなケース（講師3人、生徒10人、数学・英語） */
export function randomCase(seed: number): SchedulerInput {
  const r = rng(seed);
  const slots = weekSlots();
  const teachers = ["T1", "T2", "T3"];
  const students = Array.from({ length: 10 }, (_, i) => `S${i + 1}`);
  const ts: SchedulerTeacher[] = teachers.map((id) => ({
    id,
    slots: slots
      .filter(() => r.chance(0.35))
      .map((s) => {
        const f = r.chance(0.8) ? "ALL" : r.chance(0.5) ? "ONLY" : "EXCEPT";
        return {
          slotId: s.id,
          preferred: r.chance(0.3),
          studentFilter: f,
          studentIds: f === "ALL" ? [] : students.filter(() => r.chance(0.3)),
        };
      }),
  }));
  const ss: SchedulerStudent[] = students.map((id) => ({
    id,
    availableSlotIds: slots.filter(() => r.chance(0.3)).map((s) => s.id),
    requests: ["math", "english"]
      .filter(() => r.chance(0.85))
      .map((subjectId) => {
        const chosen = teachers.filter(() => r.chance(0.45));
        return { subjectId, count: r.int(4), teacherIds: chosen.length ? chosen : [r.pick(teachers)] };
      }),
  }));
  return { slots, teachers: ts, students: ss, maxParallel: r.pick([1, 2, 2, 3]), maxWeeklyPerSubject: 3 };
}
