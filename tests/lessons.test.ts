import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, userClient } from "./helpers.js";
import { jstDateTime } from "../src/shared/time.js";
import { getOrCreateWeek } from "../src/server/admin/weeks.js";
import type { MyLessonsView } from "../src/shared/lesson-types.js";

const { db, clock, app, notifier } = await setupTestApp();
const WEEK = "2026-12-14";
const at = (d: string, t: string) => jstDateTime(d, t);
const TUE18 = at("2026-12-15", "18:00");
const WED17 = at("2026-12-16", "17:00");

type Client = Awaited<ReturnType<typeof userClient>>;
let student: Client, teacher: Client, other: Client;
let admin: Awaited<ReturnType<typeof adminClient>>;
let ids: Record<string, string>;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

beforeEach(async () => {
  clock.set(new Date("2026-12-14T08:00:00+09:00"));
  const base = await resetData(db);
  const s2 = await db.user.create({
    data: { role: "STUDENT", loginCode: "102", familyName: "生徒", givenName: "二", familyNameKana: "せいと", givenNameKana: "に", email: "s2@example.com", student: { create: {} } },
  });
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  await db.assignment.createMany({
    data: [
      { studentId: base.student.id, subjectId: math.id, teacherId: base.teacher.id },
      { studentId: s2.id, subjectId: math.id, teacherId: base.teacher.id },
    ],
  });
  const week = await getOrCreateWeek(db, WEEK);
  ids = { s1: base.student.id, s2: s2.id, t1: base.teacher.id, math: math.id, week: week.id };
  const mk = (startAt: Date, status: "TENTATIVE" | "CONFIRMED", studentId = ids.s1) =>
    db.lesson.create({
      data: { weekId: week.id, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), studentId, subjectId: math.id, teacherId: ids.t1, status },
    });
  const l1 = await mk(TUE18, "TENTATIVE");
  const l2 = await mk(WED17, "TENTATIVE");
  ids.l1 = l1.id;
  ids.l2 = l2.id;
  notifier.events.length = 0;
  admin = await adminClient(app);
  student = await userClient(app, "101", "やまだ", "はなこ");
  teacher = await userClient(app, "01", "さとう", "いちろう");
  other = await userClient(app, "102", "せいと", "に");
});

const myLessons = async (c: Client, who: "student" | "teacher") => ((await c("GET", `/api/${who}/lessons`)).json() as MyLessonsView).lessons;
describe("自分の授業と欠席連絡", () => {
  it("「仮」の授業は生徒・講師に見せない。確定すると見える", async () => {
    expect(await myLessons(student, "student")).toEqual([]);
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    const s = await myLessons(student, "student");
    expect(s.map((l) => l.startAt)).toEqual([TUE18.toISOString(), WED17.toISOString()]);
    expect(s[0]).toMatchObject({ subjectName: "数学", partnerName: "", status: "CONFIRMED", canReportAbsence: true });
    const t = await myLessons(teacher, "teacher");
    expect(t[0]).toMatchObject({ partnerName: "山田 花子", canReportAbsence: false });
    expect(await myLessons(other, "student")).toEqual([]);
  });

  it("欠席連絡: 1時間前までは通常、1時間を切っても連絡でき「直前」と記録。開始後はできない", async () => {
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    const report = (id: string) => adminlessPost(student, `/api/student/lessons/${id}/absence`);

    clock.set(new Date("2026-12-15T16:00:00+09:00"));
    const r1 = await report(ids.l1);
    expect(r1.statusCode).toBe(200);
    expect(r1.json().late).toBe(false);
    expect((await report(ids.l1)).statusCode).toBe(409); // 二重

    clock.set(new Date("2026-12-16T16:30:00+09:00")); // 水17:00の30分前
    const r2 = await report(ids.l2);
    expect(r2.json().late).toBe(true);
    const s = await myLessons(student, "student");
    expect(s.find((l) => l.id === ids.l2)).toMatchObject({ status: "ABSENT", lateAbsence: true, canReportAbsence: false });
    expect(notifier.events.filter((e) => e.type === "ABSENCE_REPORTED")).toHaveLength(2);
    // 講師にも欠席が見える
    expect((await myLessons(teacher, "teacher")).every((l) => l.status === "ABSENT")).toBe(true);
    // 塾長の表でも欠席
    const board = (await admin("GET", `/api/admin/schedule?week=${WEEK}`)).json();
    expect(board.lessons.every((l: { status: string }) => l.status === "ABSENT")).toBe(true);
  });

  it("開始後・他人の授業・確定前の授業は欠席連絡できない", async () => {
    expect((await adminlessPost(student, `/api/student/lessons/${ids.l1}/absence`)).statusCode).toBe(409); // 仮
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    expect((await adminlessPost(other, `/api/student/lessons/${ids.l1}/absence`)).statusCode).toBe(409);
    clock.set(new Date("2026-12-15T18:00:00+09:00"));
    expect((await adminlessPost(student, `/api/student/lessons/${ids.l1}/absence`)).statusCode).toBe(409);
    expect((await adminlessPost(teacher, `/api/student/lessons/${ids.l2}/absence`)).statusCode).toBe(403);
  });

  it("確定・確定後の追加・変更・取消で、通知のきっかけが出る（確定前の修正では出ない）", async () => {
    await admin("PATCH", `/api/admin/lessons/${ids.l1}`, { weekStart: WEEK, startAt: at("2026-12-15", "18:30").toISOString(), studentId: ids.s1, subjectId: ids.math, teacherId: ids.t1 });
    expect(notifier.events).toEqual([]);
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    expect(notifier.events.map((e) => e.type)).toEqual(["WEEK_CONFIRMED"]);
    await admin("POST", "/api/admin/lessons", { weekStart: WEEK, startAt: TUE18.toISOString(), studentId: ids.s2, subjectId: ids.math, teacherId: ids.t1 });
    await admin("PATCH", `/api/admin/lessons/${ids.l2}`, { weekStart: WEEK, startAt: at("2026-12-16", "17:30").toISOString(), studentId: ids.s1, subjectId: ids.math, teacherId: ids.t1 });
    await admin("DELETE", `/api/admin/lessons/${ids.l1}`);
    expect(notifier.events.map((e) => e.type)).toEqual(["WEEK_CONFIRMED", "LESSON_ADDED", "LESSON_CHANGED", "LESSON_CANCELLED"]);
    const changed = notifier.events[2]!;
    if (changed.type !== "LESSON_CHANGED") throw new Error();
    expect(changed.before.startAt).toEqual(WED17);
    expect(changed.after.startAt).toEqual(at("2026-12-16", "17:30"));
  });
});

function adminlessPost(c: Client, url: string) {
  return c("POST", url, {});
}
