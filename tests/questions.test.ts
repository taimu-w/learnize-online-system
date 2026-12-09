import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, TEST_BIRTH, userClient } from "./helpers.js";
import type { AdminQuestionsView, AnswerCountsView, StaffQuestion, StudentQuestion } from "../src/shared/question-types.js";

const { db, clock, app } = await setupTestApp();

type Client = Awaited<ReturnType<typeof userClient>>;
let s1: Client, s2: Client, t1: Client, t2: Client;
let admin: Awaited<ReturnType<typeof adminClient>>;
let ids: Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

beforeEach(async () => {
  clock.set(new Date("2026-12-14T19:00:00+09:00"));
  const base = await resetData(db);
  await db.user.create({
    data: { role: "STUDENT", loginCode: "202", familyName: "生徒", givenName: "二", familyNameKana: "せいと", givenNameKana: "に", email: "s2@example.com", birthDate: TEST_BIRTH, student: { create: {} } },
  });
  const te2 = await db.user.create({
    data: { role: "TEACHER", loginCode: "12", familyName: "講師", givenName: "二", familyNameKana: "こうし", givenNameKana: "に", email: "t2@example.com", birthDate: TEST_BIRTH },
  });
  ids = { t1: base.teacher.id, t2: te2.id };
  s1 = await userClient(app, "201");
  s2 = await userClient(app, "202");
  t1 = await userClient(app, "11");
  t2 = await userClient(app, "12");
  admin = await adminClient(app);
});

const ask = async (c: Client, body = "$x^2=4$ の解き方") => {
  const r = await c("POST", "/api/student/questions", { body });
  expect(r.statusCode).toBe(200);
  return (r.json() as { id: string }).id;
};
const mine = async (c: Client) => (await c("GET", "/api/student/questions")).json() as StudentQuestion[];
const adminView = async () => (await admin("GET", "/api/admin/questions")).json() as AdminQuestionsView;
const teacherView = async (c: Client) => (await c("GET", "/api/teacher/questions")).json() as StaffQuestion[];

describe("質問の流れ", () => {
  it("送る → 割り当て → 回答 → 差し戻し → 書き直し → 承認 → 生徒に届く", async () => {
    const id = await ask(s1);
    expect((await mine(s1))[0]).toMatchObject({ id, status: "受付済み", answer: null });
    expect((await teacherView(t1))).toEqual([]); // 割り当て前は講師に見えない

    expect((await admin("POST", `/api/admin/questions/${id}/assign`, { teacherId: ids.t1 })).statusCode).toBe(200);
    expect((await mine(s1))[0]!.status).toBe("解答中");
    expect((await teacherView(t1))[0]).toMatchObject({ id, status: "ASSIGNED", studentName: "山田 花子" });
    expect(await teacherView(t2)).toEqual([]);

    // 承認する回答がまだない
    expect((await admin("POST", `/api/admin/questions/${id}/approve`)).statusCode).toBe(409);

    expect((await t1("POST", `/api/teacher/questions/${id}/answer`, { body: "x=±2" })).statusCode).toBe(200);
    expect((await mine(s1))[0]).toMatchObject({ status: "解答中", answer: null });
    // 確認待ちの間は書き直せない
    expect((await t1("POST", `/api/teacher/questions/${id}/answer`, { body: "x=2" })).statusCode).toBe(409);

    expect((await admin("POST", `/api/admin/questions/${id}/return`, { comment: "途中式も書いてください" })).statusCode).toBe(200);
    const tq = (await teacherView(t1))[0]!;
    expect(tq.status).toBe("RETURNED");
    expect(tq.answers[0]).toMatchObject({ review: "RETURNED", reviewComment: "途中式も書いてください" });
    expect((await mine(s1))[0]!.status).toBe("解答中");

    expect((await t1("POST", `/api/teacher/questions/${id}/answer`, { body: "x^2-4=0 より (x-2)(x+2)=0、x=±2" })).statusCode).toBe(200);
    expect((await admin("POST", `/api/admin/questions/${id}/approve`)).statusCode).toBe(200);

    const sq = (await mine(s1))[0]!;
    expect(sq).toMatchObject({ status: "解答済み", answer: "x^2-4=0 より (x-2)(x+2)=0、x=±2" });
    // 回答した講師は生徒に分からない
    expect(JSON.stringify(await (await s1("GET", "/api/student/questions")).body)).not.toContain("佐藤");
    expect((await adminView()).questions[0]).toMatchObject({ status: "ANSWERED", teacherName: "佐藤 一郎" });
  });

  it("他の生徒の質問は見えない", async () => {
    await ask(s1);
    expect(await mine(s2)).toEqual([]);
  });

  it("担当でない講師は回答できない。生徒・講師は管理者の操作ができない", async () => {
    const id = await ask(s1);
    await admin("POST", `/api/admin/questions/${id}/assign`, { teacherId: ids.t1 });
    expect((await t2("POST", `/api/teacher/questions/${id}/answer`, { body: "a" })).statusCode).toBe(409);
    expect((await t1("POST", `/api/admin/questions/${id}/approve`)).statusCode).toBe(403);
    expect((await s1("GET", "/api/admin/questions")).statusCode).toBe(403);
  });

  it("空の質問は送れない", async () => {
    expect((await s1("POST", "/api/student/questions", { body: "  " })).statusCode).toBe(400);
  });

  it("割り当て直すと、確認待ちの回答は取り下げになり、新しい講師が書く", async () => {
    const id = await ask(s1);
    await admin("POST", `/api/admin/questions/${id}/assign`, { teacherId: ids.t1 });
    await t1("POST", `/api/teacher/questions/${id}/answer`, { body: "a" });
    expect((await admin("POST", `/api/admin/questions/${id}/assign`, { teacherId: ids.t2 })).statusCode).toBe(200);
    expect(await teacherView(t1)).toEqual([]);
    const q = (await teacherView(t2))[0]!;
    expect(q.status).toBe("ASSIGNED");
    expect(q.answers).toEqual([]); // ほかの講師の回答は見えない
    expect((await adminView()).questions[0]!.answers[0]!.review).toBe("RETURNED");
  });
});

describe("期限の目安と回答件数", () => {
  it("期限の目安（初期値3日）を過ぎた未承認の質問は管理者に表示する。日数は設定で変えられる", async () => {
    await ask(s1);
    clock.advance(3 * DAY - 60_000);
    expect((await adminView()).questions[0]!.overdue).toBe(false);
    clock.advance(2 * 60_000);
    const v = await adminView();
    expect(v.dueDays).toBe(3);
    expect(v.questions[0]!.overdue).toBe(true);

    await db.appSettings.update({ where: { id: 1 }, data: { questionDueDays: 5 } });
    expect((await adminView()).questions[0]!.overdue).toBe(false);
  });

  it("講師ごとの回答件数を月別に数える（承認した月）", async () => {
    for (const teacherId of [ids.t1, ids.t1, ids.t2]) {
      const id = await ask(s1);
      await admin("POST", `/api/admin/questions/${id}/assign`, { teacherId });
      const c = teacherId === ids.t1 ? t1 : t2;
      await c("POST", `/api/teacher/questions/${id}/answer`, { body: "回答" });
      await admin("POST", `/api/admin/questions/${id}/approve`);
    }
    const dec = (await (await admin("GET", "/api/admin/questions/counts?month=2026-12")).json()) as AnswerCountsView;
    expect(dec.rows.map((r) => r.count)).toEqual([2, 1]);
    const jan = (await (await admin("GET", "/api/admin/questions/counts?month=2027-01")).json()) as AnswerCountsView;
    expect(jan.rows.map((r) => r.count)).toEqual([0, 0]);
    expect((await admin("GET", "/api/admin/questions/counts?month=2026-13")).statusCode).toBe(400);
  });
});
