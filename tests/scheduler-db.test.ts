import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestApp } from "./helpers.js";
import { jstDateTime } from "../src/shared/time.js";
import { getOrCreateWeek } from "../src/server/admin/weeks.js";
import { buildSchedulerInput } from "../src/server/scheduler/build-input.js";
import { autoSchedule, checkHardRules } from "../src/scheduler/index.js";

const { db, app } = await setupTestApp();
const WEEK = "2026-12-14";
const at = (d: string, t: string) => jstDateTime(d, t);

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

async function makeStudent(code: string) {
  return db.user.create({
    data: {
      role: "STUDENT",
      loginCode: code,
      familyName: "生徒",
      givenName: code,
      familyNameKana: "せいと",
      givenNameKana: `あ${code}`,
      email: `s${code}@example.com`,
      student: { create: {} },
    },
  });
}

describe("提出内容から自動調整の入力を作る", () => {
  let ids: Record<string, string>;
  beforeEach(async () => {
    const base = await resetData(db);
    const t2 = await db.user.create({
      data: { role: "TEACHER", loginCode: "12", familyName: "講師", givenName: "二", familyNameKana: "こうし", givenNameKana: "に", email: "t2@example.com" },
    });
    const s2 = await makeStudent("202");
    const s3 = await makeStudent("203");
    const s4 = await makeStudent("204");
    const s5 = await makeStudent("205");
    const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
    const eng = await db.subject.findUniqueOrThrow({ where: { name: "英語" } });
    ids = { s1: base.student.id, s2: s2.id, s3: s3.id, s4: s4.id, s5: s5.id, t1: base.teacher.id, t2: t2.id, math: math.id, eng: eng.id };
    const week = await getOrCreateWeek(db, WEEK);
    for (const s of [ids.s1, ids.s2, ids.s3, ids.s4, ids.s5]) {
      await db.assignment.create({ data: { studentId: s, subjectId: math.id, teacherId: ids.t1 } });
    }
    await db.assignment.create({ data: { studentId: ids.s1, subjectId: math.id, teacherId: ids.t2 } });
    await db.assignment.create({ data: { studentId: ids.s1, subjectId: eng.id, teacherId: ids.t2 } });
    // 講師1: 月17:00・17:30（17:30 は「希望」、生徒2以外）。講師2: 管理者が今週休み
    await db.teacherSubmission.create({
      data: {
        weekId: week.id,
        teacherId: ids.t1,
        submittedAt: new Date(),
        slots: {
          create: [
            { startAt: at("2026-12-14", "17:00"), preference: "AVAILABLE" },
            { startAt: at("2026-12-14", "17:30"), preference: "PREFERRED", studentFilter: "EXCEPT", students: { create: [{ studentId: ids.s2 }] } },
          ],
        },
      },
    });
    await db.teacherSubmission.create({
      data: { weekId: week.id, teacherId: ids.t2, submittedAt: new Date(), slots: { create: [{ startAt: at("2026-12-14", "18:00"), preference: "AVAILABLE" }] } },
    });
    await db.weekOff.createMany({ data: [{ weekId: week.id, userId: ids.t2 }, { weekId: week.id, userId: ids.s4 }] });
    const sub = (studentId: string, slots: string[], extra: object = {}) =>
      db.studentSubmission.create({
        data: {
          weekId: week.id,
          studentId,
          submittedAt: new Date(),
          slots: { create: slots.map((t) => ({ startAt: at("2026-12-14", t) })) },
          requests: { create: [{ subjectId: math.id, count: 1 }, { subjectId: eng.id, count: 1 }] },
          ...extra,
        },
      });
    await sub(ids.s1, ["17:00", "17:30", "18:00"]);
    await sub(ids.s2, ["17:00", "17:30"]);
    await sub(ids.s3, ["17:30"], { isOff: true });
    await sub(ids.s4, ["17:00"]);
    // 生徒5は未提出
  });

  it("対象外の生徒・休みの講師を除き、担当・生徒指定・希望を入れる", async () => {
    const { input, excluded } = await buildSchedulerInput(db, WEEK);
    expect(input.slots).toHaveLength(54);
    expect(input.slots[1]).toMatchObject({ order: 1 });
    expect(input.teachers.map((t) => t.id)).toEqual([ids.t1]);
    expect(input.students.map((s) => s.id).sort()).toEqual([ids.s1, ids.s2].sort());
    expect(new Map(excluded.map((e) => [e.studentId, e.reason]))).toEqual(
      new Map([
        [ids.s3, "OFF"],
        [ids.s4, "OFF_BY_ADMIN"],
        [ids.s5, "NOT_SUBMITTED"],
      ]),
    );
    const s1 = input.students.find((s) => s.id === ids.s1)!;
    // 英語の担当は講師2だけ（休み）だが、入力には担当として残す（割り当ては講師2の枠がないのでできない）
    expect(s1.requests.find((r) => r.subjectId === ids.math)!.teacherIds.sort()).toEqual([ids.t1, ids.t2].sort());
    // 生徒2は英語の担当がいないので、英語の希望は入れない
    expect(input.students.find((s) => s.id === ids.s2)!.requests.map((r) => r.subjectId)).toEqual([ids.math]);

    const r = await autoSchedule(input);
    expect(checkHardRules(input, r.lessons)).toEqual([]);
    // 生徒2は 17:30 が「この生徒以外」なので 17:00、生徒1は 17:30（講師の希望）
    expect(r.lessons.map((l) => [l.studentId, l.slotId]).sort()).toEqual(
      [
        [ids.s1, at("2026-12-14", "17:30").toISOString()],
        [ids.s2, at("2026-12-14", "17:00").toISOString()],
      ].sort(),
    );
    expect(r.unmetFirst).toEqual([{ studentId: ids.s1, subjectId: ids.eng }]);
  });
});
