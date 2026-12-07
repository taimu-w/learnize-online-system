import { describe, expect, it } from "vitest";
import {
  autoSchedule,
  checkHardRules,
  summarize,
  type ScheduledLesson,
  type SchedulerInput,
  type SchedulerScores,
} from "../src/scheduler/index.js";
import { input, randomCase, range, rng, sid, student, teacher, weekSlots } from "./scheduler-fixtures.js";

const M = "math";
const E = "english";

async function run(inp: SchedulerInput) {
  const result = await autoSchedule(inp);
  expect(checkHardRules(inp, result.lessons)).toEqual([]);
  return result;
}
const of = (lessons: ScheduledLesson[], studentId: string, subjectId?: string) =>
  lessons.filter((l) => l.studentId === studentId && (!subjectId || l.subjectId === subjectId));

describe("自動調整: 必ず守るルール", () => {
  it("講師と生徒の両方が空いている枠に、担当講師で入れる", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", [sid(1, 0), sid(2, 3)])],
        students: [student("S1", [sid(2, 3), sid(3, 0)], { [M]: { count: 1, teachers: ["T1"] } })],
      }),
    );
    expect(r.lessons).toEqual([{ slotId: sid(2, 3), teacherId: "T1", studentId: "S1", subjectId: M }]);
    expect(r.unmetFirst).toEqual([]);
  });

  it("同じ生徒の同じ教科は同じ日に2回入れない（違う教科は同じ日でよい）", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", range(1, 0, 3))],
        students: [
          student("S1", range(1, 0, 3), {
            [M]: { count: 3, teachers: ["T1"] },
            [E]: { count: 1, teachers: ["T1"] },
          }),
        ],
      }),
    );
    expect(of(r.lessons, "S1", M)).toHaveLength(1);
    expect(of(r.lessons, "S1", E)).toHaveLength(1);
    expect(r.shortfall).toEqual([{ studentId: "S1", subjectId: M, requested: 3, assigned: 1 }]);
  });

  it("希望回数0回の教科は入れない。希望回数は上限で切る", async () => {
    const days = [1, 2, 3, 4, 5, 6].map((d) => sid(d, 0));
    const r = await run(
      input({
        maxWeeklyPerSubject: 2,
        teachers: [teacher("T1", days), teacher("T2", days.map((s) => s.replace("-0", "-1")))],
        students: [
          student("S1", days, { [M]: { count: 3, teachers: ["T1"] } }),
          student("S2", days.map((s) => s.replace("-0", "-1")), { [E]: { count: 0, teachers: ["T2"] } }),
        ],
      }),
    );
    expect(of(r.lessons, "S1")).toHaveLength(2);
    expect(of(r.lessons, "S2")).toHaveLength(0);
    expect(r.unmetFirst).toEqual([]);
  });

  it("同じ時間は最大の部屋数まで。入らなかった生徒は「1回も取れない」に出る", async () => {
    const slot = sid(1, 0);
    const r = await run(
      input({
        maxParallel: 2,
        teachers: ["T1", "T2", "T3"].map((t) => teacher(t, [slot])),
        students: ["S1", "S2", "S3"].map((s, i) => student(s, [slot], { [M]: { count: 1, teachers: [`T${i + 1}`] } })),
      }),
    );
    expect(r.lessons).toHaveLength(2);
    expect(r.unmetFirst).toHaveLength(1);
  });

  it("講師の生徒指定（この生徒のみ／この生徒以外）を守る", async () => {
    const t = teacher("T1", [sid(1, 0), sid(1, 1)]);
    t.slots[0]!.studentFilter = "ONLY";
    t.slots[0]!.studentIds = ["S2"];
    t.slots[1]!.studentFilter = "EXCEPT";
    t.slots[1]!.studentIds = ["S1"];
    const r = await run(
      input({
        teachers: [t],
        students: [
          student("S1", [sid(1, 0), sid(1, 1)], { [M]: { count: 1, teachers: ["T1"] } }),
          student("S2", [sid(1, 0), sid(1, 1)], { [M]: { count: 1, teachers: ["T1"] } }),
        ],
      }),
    );
    expect(of(r.lessons, "S2")).toHaveLength(1);
    expect(of(r.lessons, "S1")).toHaveLength(0);
    expect(r.unmetFirst).toEqual([{ studentId: "S1", subjectId: M }]);
  });

  it("担当講師が複数いる教科は、空いているほうの講師に入れる", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", [sid(1, 0)]), teacher("T2", [sid(2, 0)])],
        students: [student("S1", [sid(2, 0)], { [M]: { count: 1, teachers: ["T1", "T2"] } })],
      }),
    );
    expect(r.lessons).toEqual([{ slotId: sid(2, 0), teacherId: "T2", studentId: "S1", subjectId: M }]);
  });

  it("すでに入っている授業と重ならない・部屋数や回数に数える", async () => {
    const r = await run(
      input({
        maxParallel: 1,
        teachers: [teacher("T1", [sid(1, 0), sid(2, 0)]), teacher("T2", [sid(1, 0), sid(3, 0)])],
        students: [student("S1", [sid(1, 0), sid(2, 0), sid(3, 0)], { [M]: { count: 2, teachers: ["T1", "T2"] } })],
        existing: [{ slotId: sid(1, 0), teacherId: "T2", studentId: "S9", subjectId: E }],
      }),
    );
    expect(r.lessons.map((l) => l.slotId).sort()).toEqual([sid(2, 0), sid(3, 0)]);
  });
});

describe("自動調整: 優先順", () => {
  it("1. 全員の1回目を、ほかの生徒の2回目以降より先に入れる", async () => {
    const slots = [sid(1, 0), sid(2, 0), sid(3, 0)];
    const r = await run(
      input({
        teachers: [teacher("T1", slots)],
        students: [
          student("S1", slots, { [M]: { count: 3, teachers: ["T1"] } }),
          student("S2", [sid(2, 0)], { [M]: { count: 1, teachers: ["T1"] } }),
        ],
      }),
    );
    expect(of(r.lessons, "S2")).toHaveLength(1);
    expect(of(r.lessons, "S1")).toHaveLength(2);
    expect(r.unmetFirst).toEqual([]);
  });

  it("2. 2回目以降も、講師の都合（空き・希望など）より先に希望回数まで入れる", async () => {
    // 2回目を入れると講師の授業が飛び飛びになるが、それでも入れる
    const r = await run(
      input({
        teachers: [teacher("T1", [sid(1, 0), sid(2, 0), sid(2, 4)], { preferred: [sid(1, 0)] })],
        students: [
          student("S1", [sid(2, 0), sid(1, 0)], { [M]: { count: 2, teachers: ["T1"] } }),
          student("S2", [sid(2, 4)], { [M]: { count: 1, teachers: ["T1"] } }),
        ],
      }),
    );
    expect(r.lessons).toHaveLength(3);
  });

  it("3. 講師の授業が飛び飛びにならないように入れる", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", range(1, 0, 4))],
        students: [
          student("S1", [sid(1, 0)], { [M]: { count: 1, teachers: ["T1"] } }),
          student("S2", [sid(1, 1), sid(1, 4)], { [M]: { count: 1, teachers: ["T1"] } }),
        ],
      }),
    );
    expect(of(r.lessons, "S2")[0]!.slotId).toBe(sid(1, 1));
    expect(r.scores.teacherGaps).toBe(0);
  });

  it("3. は 4.（講師の希望）より優先する", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", range(1, 0, 4), { preferred: [sid(1, 4)] })],
        students: [
          student("S1", [sid(1, 0)], { [M]: { count: 1, teachers: ["T1"] } }),
          student("S2", [sid(1, 1), sid(1, 4)], { [M]: { count: 1, teachers: ["T1"] } }),
        ],
      }),
    );
    expect(of(r.lessons, "S2")[0]!.slotId).toBe(sid(1, 1));
  });

  it("4. 講師の「希望」の枠に入れる", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", [sid(1, 0), sid(3, 0)], { preferred: [sid(3, 0)] })],
        students: [student("S1", [sid(1, 0), sid(3, 0)], { [M]: { count: 1, teachers: ["T1"] } })],
      }),
    );
    expect(r.lessons[0]!.slotId).toBe(sid(3, 0));
  });

  it("4. は 5.（出勤日数）より優先する", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", [sid(1, 0), sid(1, 1), sid(2, 0)], { preferred: [sid(2, 0)] })],
        students: [
          student("S1", [sid(1, 0)], { [M]: { count: 1, teachers: ["T1"] } }),
          student("S2", [sid(1, 1), sid(2, 0)], { [M]: { count: 1, teachers: ["T1"] } }),
        ],
      }),
    );
    expect(of(r.lessons, "S2")[0]!.slotId).toBe(sid(2, 0));
    expect(r.scores.teacherDays).toBe(2);
  });

  it("5. 講師の出勤日数を少なくする", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", [sid(1, 0), sid(1, 1), sid(2, 0), sid(2, 1)])],
        students: [
          student("S1", [sid(1, 0), sid(2, 0)], { [M]: { count: 1, teachers: ["T1"] } }),
          student("S2", [sid(1, 1), sid(2, 1)], { [M]: { count: 1, teachers: ["T1"] } }),
        ],
      }),
    );
    expect(r.scores.teacherDays).toBe(1);
  });

  it("6. 講師どうしのコマ数を平等にする（出勤日数が同じなら）", async () => {
    // T1・T2 とも月曜は出勤する（T1 は既存の授業、T2 は S4 の英語）。S1〜S3 の数学をどちらに入れるか
    const r = await run(
      input({
        teachers: [teacher("T1", range(1, 0, 3)), teacher("T2", range(1, 0, 3))],
        students: [
          ...["S1", "S2", "S3"].map((s) => student(s, range(1, 1, 3), { [M]: { count: 1, teachers: ["T1", "T2"] } })),
          student("S4", [sid(1, 0)], { [E]: { count: 1, teachers: ["T2"] } }),
        ],
        existing: [{ slotId: sid(1, 4), teacherId: "T1", studentId: "S9", subjectId: E }],
      }),
    );
    const load = (t: string) => r.lessons.filter((l) => l.teacherId === t).length + (t === "T1" ? 1 : 0);
    expect([load("T1"), load("T2")].sort()).toEqual([2, 3]);
    expect(r.scores.loadSpread).toBe(1);
    expect(r.scores.teacherGaps).toBe(0);
  });

  it("7. 同じ時間にできるだけ1部屋にまとめる", async () => {
    const r = await run(
      input({
        teachers: [teacher("T1", [sid(1, 0), sid(1, 1)]), teacher("T2", [sid(1, 0), sid(1, 1)])],
        students: [
          student("S1", [sid(1, 0), sid(1, 1)], { [M]: { count: 1, teachers: ["T1"] } }),
          student("S2", [sid(1, 0), sid(1, 1)], { [M]: { count: 1, teachers: ["T2"] } }),
        ],
      }),
    );
    expect(r.scores.overlaps).toBe(0);
    expect(new Set(r.lessons.map((l) => l.slotId)).size).toBe(2);
  });

  it("候補がまったくないときは空の結果を返す", async () => {
    const r = await run(input({ teachers: [], students: [student("S1", [sid(1, 0)], { [M]: { count: 1, teachers: ["T1"] } })] }));
    expect(r.lessons).toEqual([]);
    expect(r.unmetFirst).toEqual([{ studentId: "S1", subjectId: M }]);
  });
});

describe("自動調整: ランダムなケース（プロパティテスト）", () => {
  it("講師3人・生徒10人・2教科のケース 40件で、必ず守るルールの違反が0件", async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const inp = randomCase(seed);
      const r = await autoSchedule(inp);
      expect(checkHardRules(inp, r.lessons), `seed ${seed}`).toEqual([]);
      // 1回も取れなかった生徒の一覧が結果と一致する
      for (const u of r.unmetFirst) expect(of(r.lessons, u.studentId, u.subjectId)).toHaveLength(0);
    }
  }, 120_000);

  it("小さなケースで、総当たりで求めた最良の結果と優先順の値が一致する", async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const inp = tinyCase(seed);
      const r = await autoSchedule(inp);
      expect(checkHardRules(inp, r.lessons)).toEqual([]);
      expect(scoreVector(r.scores), `seed ${seed}`).toEqual(scoreVector(bruteForceBest(inp)));
    }
  }, 120_000);
});

/** 1日4枠×2日、講師2人、生徒3人の小さなケース */
function tinyCase(seed: number): SchedulerInput {
  const r = rng(seed * 7919);
  const slots = weekSlots([1, 2], 3);
  const ids = slots.map((s) => s.id);
  const teachers = ["T1", "T2"].map((t) =>
    teacher(
      t,
      ids.filter(() => r.chance(0.5)),
      { preferred: ids.filter(() => r.chance(0.3)) },
    ),
  );
  const students = ["S1", "S2", "S3"].map((s) =>
    student(s, ids.filter(() => r.chance(0.45)), {
      [M]: { count: r.int(3), teachers: r.chance(0.5) ? ["T1", "T2"] : [r.pick(["T1", "T2"])] },
    }),
  );
  return { slots, teachers, students, maxParallel: r.pick([1, 2]), maxWeeklyPerSubject: 3 };
}

const scoreVector = (s: SchedulerScores) => [
  -s.firstLessons,
  -s.totalLessons,
  s.teacherGaps,
  -s.preferredLessons,
  s.teacherDays,
  s.loadSpread,
  s.overlaps,
];

function bruteForceBest(inp: SchedulerInput): SchedulerScores {
  const all: ScheduledLesson[] = [];
  for (const st of inp.students)
    for (const req of st.requests)
      for (const t of req.teacherIds)
        for (const slotId of st.availableSlotIds)
          all.push({ slotId, teacherId: t, studentId: st.id, subjectId: req.subjectId });
  const cand = all.filter((l) => checkHardRules(inp, [l]).length === 0);
  let best: number[] | undefined;
  let bestScores!: SchedulerScores;
  const chosen: ScheduledLesson[] = [];
  const visit = (i: number) => {
    if (i === cand.length) {
      const s = summarize(inp, chosen).scores;
      const v = scoreVector(s);
      if (!best || lexLess(v, best)) {
        best = v;
        bestScores = s;
      }
      return;
    }
    visit(i + 1);
    chosen.push(cand[i]!);
    if (checkHardRules(inp, chosen).length === 0) visit(i + 1);
    chosen.pop();
  };
  visit(0);
  return bestScores;
}

function lexLess(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
}
