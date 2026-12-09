import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestApp } from "./helpers.js";
import { runDueJobs } from "../src/server/jobs/runner.js";

const { db, app } = await setupTestApp();
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("学年の更新（定時の処理）", () => {
  beforeEach(async () => {
    await resetData(db); // 生徒201 は 高校1年
    for (const [code, grade] of [["202", "高校3年"], ["203", "既卒生"], ["204", "小学6年"]] as const) {
      await db.user.create({
        data: { role: "STUDENT", loginCode: code, familyName: "生徒", givenName: code, familyNameKana: "せいと", givenNameKana: `あ${code}`, email: `s${code}@example.com`, student: { create: { grade } } },
      });
    }
  });
  const grades = async () =>
    Object.fromEntries((await db.studentProfile.findMany({ include: { user: true } })).map((p) => [p.user.loginCode, p.grade]));

  it("4月1日に1回だけ上げる。形が違う学年は変えずに記録する", async () => {
    expect(await runDueJobs(db, new Date("2027-03-31T23:59:00+09:00"))).toEqual([]);
    expect(await runDueJobs(db, new Date("2027-04-01T00:00:00+09:00"))).toEqual(["grade-promotion:2027"]);
    expect(await grades()).toEqual({ "201": "高校2年", "202": "既卒生", "203": "既卒生", "204": "小学6年" });
    // 同じ年にもう一度は動かない
    expect(await runDueJobs(db, new Date("2027-04-01T00:01:00+09:00"))).toEqual([]);
    expect((await grades())["201"]).toBe("高校2年");
    const run = await db.jobRun.findUniqueOrThrow({ where: { key: "grade-promotion:2027" } });
    expect(JSON.parse(run.summary!)).toMatchObject({ promoted: 2, unknown: [{ loginCode: "204", grade: "小学6年" }] });
  });

  it("サーバーが止まっていても4月中なら後から1回実行する。4月以外は実行しない", async () => {
    expect(await runDueJobs(db, new Date("2026-12-07T09:00:00+09:00"))).toEqual([]);
    expect(await runDueJobs(db, new Date("2027-04-03T10:00:00+09:00"))).toEqual(["grade-promotion:2027"]);
    expect(await runDueJobs(db, new Date("2027-05-01T10:00:00+09:00"))).toEqual([]);
  });
});
