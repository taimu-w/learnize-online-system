/**
 * 自動調整の本体。生徒の希望・講師のシフト・担当から、その週の授業の割り当てを作る。
 * 整数計画（lp.ts）で解き、結果の要約（summarize）も作る。仕様は docs/spec/05-auto-scheduler.md
 */
import highsModule, { type LegacyHighs } from "highs";
import { LpModel, type Term } from "./lp.js";
import type {
  ScheduledLesson,
  SchedulerInput,
  SchedulerResult,
  SchedulerScores,
} from "./types.js";

// highs の型定義は ESM の default を正しく表せないので、ここで形を決める
const highsLoader = ((highsModule as unknown as { default?: unknown }).default ?? highsModule) as () => Promise<LegacyHighs>;
let highsPromise: Promise<LegacyHighs> | undefined;
function getHighs(): Promise<LegacyHighs> {
  highsPromise ??= highsLoader();
  return highsPromise;
}

/** 1段階あたりの計算時間の上限（秒）。超えたらそこまでの最良の解を使う */
const STAGE_TIME_LIMIT = 20;

interface Candidate {
  name: string;
  slotId: string;
  teacherId: string;
  studentId: string;
  subjectId: string;
  preferred: boolean;
}

/**
 * 自動調整。提出内容から授業の組み合わせを決める。
 *
 * 整数計画法（HiGHS）で、優先順を上から1つずつ最適化する（辞書式）。
 * 各段階の最適値を制約として固定してから次の段階に進むので、
 * 上の優先順を犠牲にして下の優先順を良くすることはない。
 *
 * 優先順:
 *  1. 全員の1回目（教科ごと） 2. 2回目以降を希望回数まで 3. 講師の空き枠（飛び飛び）を減らす
 *  4. 講師の希望に入れる 5. 講師の出勤日数を減らす 6. 講師のコマ数の差を減らす 7. 1部屋にまとめる
 */
export async function autoSchedule(input: SchedulerInput): Promise<SchedulerResult> {
  const highs = await getHighs();
  const existing = input.existing ?? [];
  const slotById = new Map(input.slots.map((s) => [s.id, s]));

  // すでに入っている授業でふさがっているもの
  const blocks = (e: (typeof existing)[number]) => e.blockSlotIds ?? [e.slotId];
  const busyTeacher = new Set(existing.flatMap((e) => blocks(e).map((id) => `${e.teacherId}|${id}`)));
  const busyStudent = new Set(existing.flatMap((e) => blocks(e).map((id) => `${e.studentId}|${id}`)));
  const usedRooms = new Map<string, number>();
  const existingCount = new Map<string, number>(); // 生徒|教科 → 回数
  const existingDays = new Set<string>(); // 生徒|教科|日付
  const existingTeacherSlots = new Map<string, Set<string>>(); // 講師 → 枠
  for (const e of existing) {
    for (const id of blocks(e)) usedRooms.set(id, (usedRooms.get(id) ?? 0) + 1);
    const k = `${e.studentId}|${e.subjectId}`;
    existingCount.set(k, (existingCount.get(k) ?? 0) + 1);
    const dateKey = e.dateKey ?? slotById.get(e.slotId)?.dateKey;
    if (dateKey) existingDays.add(`${k}|${dateKey}`);
    if (!existingTeacherSlots.has(e.teacherId)) existingTeacherSlots.set(e.teacherId, new Set());
    for (const id of blocks(e)) existingTeacherSlots.get(e.teacherId)!.add(id);
  }

  // 割り当ての候補（必ず守るルール 1〜3・6 をここで満たす）
  const model = new LpModel();
  const candidates: Candidate[] = [];
  const teacherSlots = new Map(
    input.teachers.map((t) => [t.id, new Map(t.slots.filter((s) => slotById.has(s.slotId)).map((s) => [s.slotId, s]))]),
  );
  // 生徒×教科ごとの「あと何回まで入れられるか」
  const remaining = new Map<string, number>();
  for (const st of input.students) {
    const avail = new Set(st.availableSlotIds.filter((id) => slotById.has(id)));
    for (const req of st.requests) {
      const key = `${st.id}|${req.subjectId}`;
      const want = Math.min(req.count, input.maxWeeklyPerSubject);
      const rest = want - (existingCount.get(key) ?? 0);
      if (rest <= 0) continue;
      remaining.set(key, rest);
      for (const teacherId of new Set(req.teacherIds)) {
        const tSlots = teacherSlots.get(teacherId);
        if (!tSlots) continue;
        for (const slotId of avail) {
          const ts = tSlots.get(slotId);
          if (!ts) continue;
          const listed = ts.studentIds.includes(st.id);
          if (ts.studentFilter === "ONLY" && !listed) continue;
          if (ts.studentFilter === "EXCEPT" && listed) continue;
          if (busyTeacher.has(`${teacherId}|${slotId}`)) continue;
          if (busyStudent.has(`${st.id}|${slotId}`)) continue;
          if (existingDays.has(`${key}|${slotById.get(slotId)!.dateKey}`)) continue;
          if ((usedRooms.get(slotId) ?? 0) >= input.maxParallel) continue;
          candidates.push({
            name: model.binary("x"),
            slotId,
            teacherId,
            studentId: st.id,
            subjectId: req.subjectId,
            preferred: ts.preferred,
          });
        }
      }
    }
  }

  const group = <K>(keyOf: (c: Candidate) => K) => {
    const m = new Map<K, Candidate[]>();
    for (const c of candidates) {
      const k = keyOf(c);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(c);
    }
    return m;
  };
  const one = (cs: Candidate[]): Term[] => cs.map((c) => [1, c.name]);

  // 必ず守るルール
  for (const cs of group((c) => `${c.teacherId}|${c.slotId}`).values()) model.add(one(cs), "<=", 1); // 4. 講師の重複
  for (const cs of group((c) => `${c.studentId}|${c.slotId}`).values()) model.add(one(cs), "<=", 1); // 4. 生徒の重複
  for (const cs of group((c) => `${c.studentId}|${c.subjectId}|${slotById.get(c.slotId)!.dateKey}`).values())
    model.add(one(cs), "<=", 1); // 5. 同じ日に同じ教科は1回
  const bySubject = group((c) => `${c.studentId}|${c.subjectId}`);
  for (const [k, cs] of bySubject) model.add(one(cs), "<=", remaining.get(k)!); // 7. 希望回数まで
  const bySlot = group((c) => c.slotId);
  for (const [slotId, cs] of bySlot)
    model.add(one(cs), "<=", input.maxParallel - (usedRooms.get(slotId) ?? 0)); // 8. 部屋数

  // --- 優先順ごとの目的 ---
  // 1. 1回目: y[生徒,教科] ≤ Σx
  const firstObj: Term[] = [];
  for (const [k, cs] of bySubject) {
    if ((existingCount.get(k) ?? 0) > 0) continue; // すでに1回ある
    const y = model.binary("y");
    model.add([[1, y], ...cs.map((c): Term => [-1, c.name])], "<=", 0);
    firstObj.push([1, y]);
  }
  // 2. 合計回数
  const totalObj: Term[] = one(candidates);

  // 3. 飛び飛び: 講師×日ごとに、最初の授業〜最後の授業の間の空き枠
  const daysSlots = new Map<string, string[]>();
  for (const s of [...input.slots].sort((a, b) => a.order - b.order)) {
    if (!daysSlots.has(s.dateKey)) daysSlots.set(s.dateKey, []);
    daysSlots.get(s.dateKey)!.push(s.id);
  }
  const byTeacherSlot = group((c) => `${c.teacherId}|${c.slotId}`);
  const gapObj: Term[] = [];
  const dayObj: Term[] = [];
  const teacherIds = [...new Set(candidates.map((c) => c.teacherId))];
  for (const t of teacherIds) {
    const fixed = existingTeacherSlots.get(t) ?? new Set<string>();
    for (const [, ids] of daysSlots) {
      const vars = ids.map((id) => byTeacherSlot.get(`${t}|${id}`) ?? []);
      if (vars.every((v) => v.length === 0)) continue;
      // a_i = Σx（＋すでにある授業なら1）
      const aTerms = (i: number): { terms: Term[]; constant: number } => ({
        terms: one(vars[i]!),
        constant: fixed.has(ids[i]!) ? 1 : 0,
      });
      // 出勤日（5）: 授業が1つでもあれば w=1
      const hasFixed = ids.some((id) => fixed.has(id));
      if (!hasFixed) {
        const w = model.binary("w");
        for (const v of vars.flat()) model.add([[1, w], [-1, v.name]], ">=", 0);
        dayObj.push([1, w]);
      }
      // f_i: その日の最初の授業が i 以前にある / l_i: 最後の授業が i 以降にある
      const n = ids.length;
      const f = ids.map(() => model.continuous("f", 0, 1));
      const l = ids.map(() => model.continuous("l", 0, 1));
      for (let i = 0; i < n; i++) {
        const a = aTerms(i);
        // f_i ≥ a_i, l_i ≥ a_i
        model.add([[1, f[i]!], ...a.terms.map(([c, v]): Term => [-c, v])], ">=", a.constant);
        model.add([[1, l[i]!], ...a.terms.map(([c, v]): Term => [-c, v])], ">=", a.constant);
        if (i > 0) model.add([[1, f[i]!], [-1, f[i - 1]!]], ">=", 0);
        if (i < n - 1) model.add([[1, l[i]!], [-1, l[i + 1]!]], ">=", 0);
        // gap_i ≥ f_i + l_i - 1 - a_i
        const g = model.continuous("g", 0);
        model.add([[1, g], [-1, f[i]!], [-1, l[i]!], ...a.terms], ">=", -1 - a.constant);
        gapObj.push([1, g]);
      }
    }
  }

  // 4. 講師の希望
  const prefObj: Term[] = one(candidates.filter((c) => c.preferred));

  // 6. コマ数の差（シフトを出した講師どうし）
  const spreadObj: Term[] = [];
  const loadTeachers = input.teachers.filter((t) => (teacherSlots.get(t.id)?.size ?? 0) > 0).map((t) => t.id);
  if (loadTeachers.length >= 2 && candidates.length > 0) {
    const maxL = model.continuous("M", 0);
    const minL = model.continuous("m", 0);
    const byTeacher = group((c) => c.teacherId);
    for (const t of loadTeachers) {
      const load = one(byTeacher.get(t) ?? []);
      const base = existing.filter((e) => e.teacherId === t).length;
      model.add([[1, maxL], ...load.map(([c, v]): Term => [-c, v])], ">=", base);
      model.add([[1, minL], ...load.map(([c, v]): Term => [-c, v])], "<=", base);
    }
    spreadObj.push([1, maxL], [-1, minL]);
  }

  // 7. 1部屋にまとめる: p_k ≥ Σx_k + 既存 - 1
  const overlapObj: Term[] = [];
  for (const [slotId, cs] of bySlot) {
    const p = model.continuous("p", 0);
    model.add([[1, p], ...cs.map((c): Term => [-1, c.name])], ">=", (usedRooms.get(slotId) ?? 0) - 1);
    overlapObj.push([1, p]);
  }

  const stages: { sense: "Maximize" | "Minimize"; obj: Term[] }[] = [
    { sense: "Maximize", obj: firstObj },
    { sense: "Maximize", obj: totalObj },
    { sense: "Minimize", obj: gapObj },
    { sense: "Maximize", obj: prefObj },
    { sense: "Minimize", obj: dayObj },
    { sense: "Minimize", obj: spreadObj },
    { sense: "Minimize", obj: overlapObj },
  ];

  let values: Record<string, number> = {};
  if (candidates.length > 0) {
    for (const stage of stages) {
      if (stage.obj.length === 0) continue;
      const sol = highs.solve(model.toLp(stage.sense, stage.obj), {
        time_limit: STAGE_TIME_LIMIT,
        mip_rel_gap: 0,
      });
      const cols = sol.Columns as Record<string, { Primal: number }>;
      if (!cols || Object.keys(cols).length === 0 || sol.Status === "Infeasible") {
        throw new Error(`自動調整の計算に失敗しました（${sol.Status}）`);
      }
      values = Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, v.Primal]));
      const best = evalTerms(stage.obj, values);
      // この段階の値を固定（整数の目的なので ±0.5 の幅）
      if (stage.sense === "Maximize") model.add(stage.obj, ">=", Math.round(best) - 0.5);
      else model.add(stage.obj, "<=", Math.round(best) + 0.5);
    }
  }

  const lessons: ScheduledLesson[] = candidates
    .filter((c) => (values[c.name] ?? 0) > 0.5)
    .map(({ slotId, teacherId, studentId, subjectId }) => ({ slotId, teacherId, studentId, subjectId }));

  return summarize(input, lessons);
}

function evalTerms(terms: Term[], values: Record<string, number>): number {
  return terms.reduce((sum, [c, v]) => sum + c * (values[v] ?? 0), 0);
}

/** 結果から、取れなかった生徒・優先順ごとの値を求める（テストでも使う） */
export function summarize(input: SchedulerInput, lessons: ScheduledLesson[]): SchedulerResult {
  const existing = input.existing ?? [];
  const all = [...existing, ...lessons];
  const slotById = new Map(input.slots.map((s) => [s.id, s]));
  const count = (studentId: string, subjectId: string) =>
    all.filter((l) => l.studentId === studentId && l.subjectId === subjectId).length;

  const unmetFirst: SchedulerResult["unmetFirst"] = [];
  const shortfall: SchedulerResult["shortfall"] = [];
  let firstLessons = 0;
  for (const st of input.students) {
    for (const req of st.requests) {
      const requested = Math.min(req.count, input.maxWeeklyPerSubject);
      if (requested <= 0) continue;
      const assigned = count(st.id, req.subjectId);
      if (assigned === 0) unmetFirst.push({ studentId: st.id, subjectId: req.subjectId });
      else firstLessons++;
      if (assigned < requested) shortfall.push({ studentId: st.id, subjectId: req.subjectId, requested, assigned });
    }
  }

  // 講師×日ごと
  const perTeacherDay = new Map<string, number[]>();
  for (const l of all) {
    const slot = slotById.get(l.slotId);
    if (!slot) continue;
    const k = `${l.teacherId}|${slot.dateKey}`;
    if (!perTeacherDay.has(k)) perTeacherDay.set(k, []);
    perTeacherDay.get(k)!.push(slot.order);
  }
  let teacherGaps = 0;
  for (const orders of perTeacherDay.values()) {
    const span = Math.max(...orders) - Math.min(...orders) + 1;
    teacherGaps += span - new Set(orders).size;
  }

  const prefSet = new Set(
    input.teachers.flatMap((t) => t.slots.filter((s) => s.preferred).map((s) => `${t.id}|${s.slotId}`)),
  );
  const loads = new Map<string, number>();
  for (const l of all) loads.set(l.teacherId, (loads.get(l.teacherId) ?? 0) + 1);
  // コマ数の差は、候補のあった講師（＝シフトを出した講師）で比べる
  const loadValues = input.teachers.filter((t) => t.slots.some((s) => slotById.has(s.slotId))).map((t) => loads.get(t.id) ?? 0);
  const rooms = new Map<string, number>();
  for (const l of all) rooms.set(l.slotId, (rooms.get(l.slotId) ?? 0) + 1);

  const scores: SchedulerScores = {
    firstLessons,
    totalLessons: lessons.length,
    teacherGaps,
    preferredLessons: lessons.filter((l) => prefSet.has(`${l.teacherId}|${l.slotId}`)).length,
    teacherDays: perTeacherDay.size,
    loadSpread: loadValues.length >= 2 ? Math.max(...loadValues) - Math.min(...loadValues) : 0,
    overlaps: [...rooms.values()].reduce((s, n) => s + Math.max(0, n - 1), 0),
  };
  return { lessons, unmetFirst, shortfall, scores };
}
