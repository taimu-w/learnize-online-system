import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, TEST_BIRTH, userClient } from "./helpers.js";
import { jstDateTime } from "../src/shared/time.js";
import type { ReflectionListView } from "../src/shared/reflection-types.js";
import type { MyLessonsView } from "../src/shared/lesson-types.js";

const { db, clock, app } = await setupTestApp();

type Client = Awaited<ReturnType<typeof userClient>>;
let s1: Client, s2: Client, t1: Client, t2: Client;
let admin: Awaited<ReturnType<typeof adminClient>>;
let ids: Record<string, string>;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const MON18 = jstDateTime("2026-12-14", "18:00");
const WED18 = jstDateTime("2026-12-16", "18:00");
const FRI18 = jstDateTime("2026-12-18", "18:00");

beforeEach(async () => {
  clock.set(new Date("2026-12-14T19:00:00+09:00")); // 月曜の授業の後
  const base = await resetData(db);
  const st2 = await db.user.create({
    data: { role: "STUDENT", loginCode: "02", familyName: "生徒", givenName: "二", familyNameKana: "せいと", givenNameKana: "に", email: "s2@example.com", birthDate: TEST_BIRTH, student: { create: {} } },
  });
  const te2 = await db.user.create({
    data: { role: "TEACHER", loginCode: "102", familyName: "講師", givenName: "二", familyNameKana: "こうし", givenNameKana: "に", email: "t2@example.com", birthDate: TEST_BIRTH },
  });
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  const mk = (startAt: Date, studentId: string, teacherId: string, status: "CONFIRMED" | "ABSENT" = "CONFIRMED") =>
    db.lesson.create({
      data: { startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), studentId, subjectId: math.id, teacherId, status },
    });
  const l1 = await mk(MON18, base.student.id, base.teacher.id); // 生徒1・講師1（終わった）
  const l2 = await mk(WED18, base.student.id, base.teacher.id); // 生徒1・講師1（これから）
  const l3 = await mk(MON18, st2.id, te2.id); // 生徒2・講師2（終わった）
  const l4 = await mk(FRI18, st2.id, te2.id, "ABSENT");
  ids = { l1: l1.id, l2: l2.id, l3: l3.id, l4: l4.id, s1: base.student.id, s2: st2.id, math: math.id };
  s1 = await userClient(app, "01");
  s2 = await userClient(app, "02");
  t1 = await userClient(app, "101");
  t2 = await userClient(app, "102");
  admin = await adminClient(app);
});

const list = async (c: Client | typeof admin, qs = "") => {
  const r = await c("GET", `/api/reflections${qs}`);
  expect(r.statusCode).toBe(200);
  return r.json() as ReflectionListView;
};
const teacherInput = { understanding: "B", comment: "よくできました", handover: "二次関数の続きから", report: "集中していた" };

describe("振り返りの記入", () => {
  it("生徒・講師は自分の授業が始まった後に書ける", async () => {
    expect((await s1("PUT", `/api/student/reflections/${ids.l1}`, { good: "因数分解", bad: "平方完成" })).statusCode).toBe(200);
    expect((await t1("PUT", `/api/teacher/reflections/${ids.l1}`, teacherInput)).statusCode).toBe(200);
    // 書き直せる
    expect((await s1("PUT", `/api/student/reflections/${ids.l1}`, { good: "因数分解", bad: "平方完成と判別式" })).statusCode).toBe(200);
    const sr = await db.studentReflection.findUniqueOrThrow({ where: { lessonId: ids.l1 } });
    expect(sr.bad).toBe("平方完成と判別式");
  });

  it("まだ始まっていない授業、欠席の授業、他人の授業には書けない", async () => {
    expect((await s1("PUT", `/api/student/reflections/${ids.l2}`, { good: "a", bad: "b" })).statusCode).toBe(409);
    expect((await s2("PUT", `/api/student/reflections/${ids.l4}`, { good: "a", bad: "b" })).statusCode).toBe(409);
    expect((await s2("PUT", `/api/student/reflections/${ids.l1}`, { good: "a", bad: "b" })).statusCode).toBe(409);
    expect((await t2("PUT", `/api/teacher/reflections/${ids.l1}`, teacherInput)).statusCode).toBe(409);
    expect((await s1("PUT", `/api/teacher/reflections/${ids.l1}`, teacherInput)).statusCode).toBe(403);
  });

  it("前回が未記入なら、未記入（空文字）として出す", async () => {
    const sv = (await (await s1("GET", "/api/student/lessons")).json()) as MyLessonsView;
    expect(sv.lessons.find((l) => l.id === ids.l2)!.previousNote).toEqual({ lessonStartAt: MON18.toISOString(), text: "" });
    const tv = (await (await t1("GET", "/api/teacher/lessons")).json()) as MyLessonsView;
    expect(tv.lessons.find((l) => l.id === ids.l2)!.previousNote).toMatchObject({ text: "" });
  });

  it("管理者権限を持つ講師: 管理者の画面（admin=1）では全体と授業報告が見え、講師の画面では講師として見える", async () => {
    expect((await t1("PUT", `/api/teacher/reflections/${ids.l1}`, { ...teacherInput, report: "報告1" })).statusCode).toBe(200);
    const get = async (q: string) => (await t2("GET", `/api/reflections${q}`)).json() as { items: { lessonId: string; teacher: { report: string | null } | null; canWriteTeacher: boolean }[] };
    // 権限がなければ admin=1 でも講師として見る（ほかの講師の授業報告は見えない）
    expect((await get("?admin=1")).items.find((i) => i.lessonId === ids.l1)?.teacher?.report ?? null).toBeNull();
    await db.user.update({ where: { loginCode: "102" }, data: { isAdmin: true } });
    expect((await get("?admin=1")).items.find((i) => i.lessonId === ids.l1)!.teacher!.report).toBe("報告1");
    expect((await get("")).items.find((i) => i.lessonId === ids.l1)?.teacher?.report ?? null).toBeNull();
    // 自分の授業は講師の画面で書ける
    expect((await get("")).items.find((i) => i.lessonId === ids.l3)!.canWriteTeacher).toBe(true);
  });

  it("講師は振り返りで延長時間を入れる。勤怠に入る", async () => {
    const put = (body: object) => t1("PUT", `/api/teacher/reflections/${ids.l1}`, { ...teacherInput, ...body });
    expect((await put({ extensionMinutes: 15 })).statusCode).toBe(200);
    let att = await db.lessonAttendance.findUniqueOrThrow({ where: { lessonId: ids.l1 } });
    expect(att.actualEndAt).toEqual(jstDateTime("2026-12-14", "18:45"));
    // 送らなければ変えない
    expect((await put({})).statusCode).toBe(200);
    att = await db.lessonAttendance.findUniqueOrThrow({ where: { lessonId: ids.l1 } });
    expect(att.actualEndAt).toEqual(jstDateTime("2026-12-14", "18:45"));
    // 講師本人と塾長には延長時間が見える。ほかの講師・生徒には見えない
    expect((await list(t1)).items.find((i) => i.lessonId === ids.l1)!.extension).toMatchObject({ minutes: 15, locked: false, source: "TEACHER" });
    expect((await list(admin)).items.find((i) => i.lessonId === ids.l1)!.extension).toMatchObject({ minutes: 15, locked: false, source: "TEACHER" });
    expect((await list(t2)).items.find((i) => i.lessonId === ids.l1)!.extension).toBeNull();
    expect((await list(s1)).items.find((i) => i.lessonId === ids.l1)!.extension).toBeNull();
    // まだ来ていない時刻（今は 19:00、予定の終了は 18:30）
    expect((await put({ extensionMinutes: 45 })).json().message).toContain("まだ来ていない");
    expect((await put({ extensionMinutes: -5 })).statusCode).toBe(400);
    // 0分で予定どおりに戻す
    expect((await put({ extensionMinutes: 0 })).statusCode).toBe(200);
    att = await db.lessonAttendance.findUniqueOrThrow({ where: { lessonId: ids.l1 } });
    expect(att.actualEndAt).toBeNull();
  });

  it("管理者が勤怠を直した授業は、延長時間を変えられない（振り返りは保存できる）", async () => {
    await t1("PUT", `/api/teacher/reflections/${ids.l1}`, { ...teacherInput, extensionMinutes: 10 });
    expect((await admin("PUT", `/api/admin/attendance/${ids.l1}`, { minutes: 60, reason: "通信不良" })).statusCode).toBe(200);
    expect((await list(t1)).items.find((i) => i.lessonId === ids.l1)!.extension).toMatchObject({ minutes: 10, locked: true, adminLocked: true });
    const r = await t1("PUT", `/api/teacher/reflections/${ids.l1}`, { ...teacherInput, extensionMinutes: 20 });
    expect(r.json().message).toContain("管理者が勤怠を直した");
    expect((await t1("PUT", `/api/teacher/reflections/${ids.l1}`, { ...teacherInput, comment: "直した" })).statusCode).toBe(200);
    expect((await t1("PUT", `/api/teacher/reflections/${ids.l1}`, { ...teacherInput, extensionMinutes: 10 })).statusCode).toBe(200);
  });

  it("理解度は A・B・C か未記入だけ", async () => {
    expect((await t1("PUT", `/api/teacher/reflections/${ids.l1}`, { ...teacherInput, understanding: "D" })).statusCode).toBe(400);
    expect((await t1("PUT", `/api/teacher/reflections/${ids.l1}`, { ...teacherInput, understanding: null })).statusCode).toBe(200);
  });
});

describe("振り返りを見られる人", () => {
  beforeEach(async () => {
    await s1("PUT", `/api/student/reflections/${ids.l1}`, { good: "因数分解", bad: "平方完成" });
    await t1("PUT", `/api/teacher/reflections/${ids.l1}`, teacherInput);
  });

  it("生徒: 自分の授業だけ。理解度とコメントは見えるが、引き継ぎ・授業報告・講師名は見えない", async () => {
    const v = await list(s1);
    expect(v.items.map((i) => i.lessonId)).toEqual([ids.l1]); // まだ始まっていない授業は出ない
    const it0 = v.items[0]!;
    expect(it0.student).toMatchObject({ good: "因数分解", bad: "平方完成" });
    expect(it0.teacher).toMatchObject({ understanding: "B", comment: "よくできました", handover: null, report: null, teacherName: "" });
    expect(it0.teacherName).toBe("");
    expect(it0.canWriteStudent).toBe(true);
    expect(v.students).toEqual([]);
    // 他の生徒には見えない
    expect((await list(s2)).items.map((i) => i.lessonId)).toEqual([ids.l3]);
  });

  it("講師: 全員の振り返りと引き継ぎが見える。授業報告は書いた講師だけ", async () => {
    const mine = (await list(t1)).items.find((i) => i.lessonId === ids.l1)!;
    expect(mine.teacher).toMatchObject({ handover: "二次関数の続きから", report: "集中していた" });
    expect(mine.canWriteTeacher).toBe(true);

    const other = await list(t2);
    const it1 = other.items.find((i) => i.lessonId === ids.l1)!;
    expect(it1.student).toMatchObject({ good: "因数分解", bad: "平方完成" });
    expect(it1.teacher).toMatchObject({ understanding: "B", comment: "よくできました", handover: "二次関数の続きから", report: null });
    expect(it1.canWriteTeacher).toBe(false);
    // 自分の授業は振り返りがなくても出る
    expect(other.items.some((i) => i.lessonId === ids.l3)).toBe(true);
    // 「自分の授業だけ」
    expect((await list(t2, "?mine=1")).items.map((i) => i.lessonId)).toEqual([ids.l3]);
  });

  it("管理者: すべて見える。生徒・教科で絞り込める", async () => {
    const v = await list(admin);
    expect(v.items.map((i) => i.lessonId).sort()).toEqual([ids.l1, ids.l3].sort());
    expect(v.items.find((i) => i.lessonId === ids.l1)!.teacher!.report).toBe("集中していた");
    expect((await list(admin, `?studentId=${ids.s2}`)).items.map((i) => i.lessonId)).toEqual([ids.l3]);
    const eng = await db.subject.findUniqueOrThrow({ where: { name: "英語" } });
    expect((await list(admin, `?subjectId=${eng.id}`)).items).toEqual([]);
    expect(v.students.length).toBe(2);
  });

  it("次の授業の前に、講師には引き継ぎ、生徒には前回のできなかったところが出る", async () => {
    const tv = (await (await t1("GET", "/api/teacher/lessons")).json()) as MyLessonsView;
    expect(tv.lessons.find((l) => l.id === ids.l2)!.previousNote).toMatchObject({ text: "二次関数の続きから" });
    const sv = (await (await s1("GET", "/api/student/lessons")).json()) as MyLessonsView;
    expect(sv.lessons.find((l) => l.id === ids.l2)!.previousNote).toMatchObject({ text: "平方完成" });
    // 前回の授業がないとき
    expect(sv.lessons.find((l) => l.id === ids.l1)!.previousNote).toBeNull();
  });

  it("ログインしていなければ見られない", async () => {
    expect((await app.inject({ method: "GET", url: "/api/reflections" })).statusCode).toBe(401);
  });
});

describe("振り返りの一覧の続き（もっと見る）", () => {
  it("同じ時刻に始まる授業がページの境目にかかっても、抜けずにすべて出る", async () => {
    // いまある終わった授業: 月曜18時の2件（l1・l3）。その前に1日1件ずつ27件、さらにその前に同じ時刻の2件を足す（合計31件）
    const math = ids.math;
    const t = await db.user.findUniqueOrThrow({ where: { loginCode: "101" } });
    const t2u = await db.user.findUniqueOrThrow({ where: { loginCode: "102" } });
    const mk = (startAt: Date, studentId: string, teacherId: string) =>
      db.lesson.create({ data: { startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), studentId, subjectId: math, teacherId, status: "CONFIRMED" } });
    for (let i = 1; i <= 27; i++) await mk(new Date(MON18.getTime() - i * 86_400_000), ids.s1, t.id);
    const pairAt = new Date(MON18.getTime() - 28 * 86_400_000);
    await mk(pairAt, ids.s1, t.id);
    await mk(pairAt, ids.s2, t2u.id);

    const seen: string[] = [];
    let page = await list(admin, "?admin=1");
    seen.push(...page.items.map((i) => i.lessonId));
    while (page.nextBefore) {
      page = await list(admin, `?admin=1&before=${encodeURIComponent(page.nextBefore)}`);
      seen.push(...page.items.map((i) => i.lessonId));
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(31);
  });
});
