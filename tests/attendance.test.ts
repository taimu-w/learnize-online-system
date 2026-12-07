import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, userClient, TEST_BIRTH } from "./helpers.js";
import { jstDateTime } from "../src/shared/time.js";
import { getOrCreateWeek } from "../src/server/admin/weeks.js";
import { computeAttendance } from "../src/server/attendance/service.js";
import type { AttendanceView } from "../src/shared/attendance-types.js";

const { db, clock, app } = await setupTestApp();
const at = (d: string, t: string) => jstDateTime(d, t);
type Client = Awaited<ReturnType<typeof userClient>>;
let teacher: Client, teacher2: Client;
let admin: Awaited<ReturnType<typeof adminClient>>;
let ids: Record<string, string>;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

type Status = "TENTATIVE" | "CONFIRMED" | "ABSENT" | "CANCELLED";
const mk = (start: Date, o: { status?: Status; kind?: "REFLECTION" | "SPECIAL" | "MANUAL"; absenceReportedAt?: Date; teacherId?: string } = {}) =>
  db.lesson.create({
    data: {
      weekId: ids.week,
      startAt: start,
      endAt: new Date(start.getTime() + 30 * 60_000),
      studentId: ids.s1,
      subjectId: ids.math,
      teacherId: o.teacherId ?? ids.t1,
      status: o.status ?? "CONFIRMED",
      kind: o.kind ?? "REFLECTION",
      absenceReportedAt: o.absenceReportedAt,
    },
  });

beforeEach(async () => {
  clock.set(new Date("2026-12-14T09:00:00+09:00"));
  const base = await resetData(db);
  const t2 = await db.user.create({
    data: { role: "TEACHER", loginCode: "102", familyName: "鈴木", givenName: "二郎", familyNameKana: "すずき", givenNameKana: "じろう", email: "t2@example.com", birthDate: TEST_BIRTH },
  });
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  const week = await getOrCreateWeek(db, "2026-12-14");
  ids = { s1: base.student.id, t1: base.teacher.id, t2: t2.id, math: math.id, week: week.id };
  admin = await adminClient(app);
  teacher = await userClient(app, "101");
  teacher2 = await userClient(app, "102");
});

describe("勤怠の計算（仕様書のルール）", () => {
  const base = { startAt: at("2026-12-14", "17:00"), endAt: at("2026-12-14", "17:30"), kind: "REFLECTION" as const, absenceReportedAt: null, attendance: null };
  it("実施は予定の時間。延長は実際の終了まで", () => {
    expect(computeAttendance({ ...base, status: "CONFIRMED" })).toMatchObject({ rule: "DONE", minutes: 30, extensionMinutes: 0 });
    const ext = computeAttendance({ ...base, status: "CONFIRMED", attendance: { actualEndAt: at("2026-12-14", "17:45"), adminMinutes: null } });
    expect(ext).toMatchObject({ minutes: 45, extensionMinutes: 15 });
  });
  it("1時間より前の欠席連絡は0分、1時間を切った欠席は減らさない（ちょうど1時間前は前の扱い）", () => {
    const early = computeAttendance({ ...base, status: "ABSENT", absenceReportedAt: at("2026-12-14", "16:00") });
    expect(early).toMatchObject({ rule: "EARLY_ABSENCE", minutes: 0 });
    const late = computeAttendance({ ...base, status: "ABSENT", absenceReportedAt: at("2026-12-14", "16:01") });
    expect(late).toMatchObject({ rule: "LATE_ABSENCE", minutes: 30 });
  });
  it("特別授業は欠席しても減らさない。取消は0分。塾長の修正が優先", () => {
    expect(computeAttendance({ ...base, kind: "SPECIAL", status: "ABSENT", absenceReportedAt: at("2026-12-13", "10:00") })).toMatchObject({ rule: "SPECIAL_ABSENCE", minutes: 30 });
    expect(computeAttendance({ ...base, status: "CANCELLED" })).toMatchObject({ rule: "CANCELLED", minutes: 0 });
    expect(computeAttendance({ ...base, status: "CANCELLED", attendance: { actualEndAt: null, adminMinutes: 30 } })).toMatchObject({ minutes: 30, autoMinutes: 0 });
  });
});

describe("勤怠の画面とAPI", () => {
  it("講師は自分の月の勤怠を見られる。仮・これからの授業は入らない", async () => {
    await mk(at("2026-12-01", "17:00"));
    await mk(at("2026-12-02", "17:00"), { status: "ABSENT", absenceReportedAt: at("2026-12-02", "16:30") });
    await mk(at("2026-12-03", "17:00"), { status: "TENTATIVE" });
    await mk(at("2026-12-04", "17:00"), { teacherId: ids.t2 });
    await mk(at("2026-12-20", "17:00")); // これから
    await mk(at("2026-11-30", "17:00")); // 先月
    const v = (await teacher("GET", "/api/teacher/attendance?month=2026-12")).json() as AttendanceView;
    expect(v.rows.map((r) => r.rule)).toEqual(["DONE", "LATE_ABSENCE"]);
    expect(v.totals).toEqual([expect.objectContaining({ teacherCode: "101", lessonCount: 2, minutes: 60 })]);
    expect((await teacher("GET", "/api/admin/attendance?from=2026-12-01&to=2026-12-31")).statusCode).toBe(403);
  });

  it("講師は振り返りで延長時間を入れる。勤怠タブでは入れられない（Q34）。日をまたぐ延長・未来・他人の授業・欠席は入れられない", async () => {
    const l = await mk(at("2026-12-13", "20:00"));
    const put = (c: Client, minutes: number, id = l.id) =>
      c("PUT", `/api/teacher/reflections/${id}`, { understanding: null, comment: "", handover: "", report: "", extensionMinutes: minutes });
    expect((await teacher("PUT", `/api/teacher/attendance/${l.id}`, { actualEnd: "20:45" })).statusCode).toBe(404);
    expect((await put(teacher2, 15)).statusCode).toBe(409);
    expect((await put(teacher, 15)).statusCode).toBe(200);
    let v = (await teacher("GET", "/api/teacher/attendance?month=2026-12")).json() as AttendanceView;
    expect(v.rows[0]).toMatchObject({ minutes: 45, extensionMinutes: 15 });
    expect((await put(teacher, 0)).statusCode).toBe(200);
    v = (await teacher("GET", "/api/teacher/attendance?month=2026-12")).json() as AttendanceView;
    expect(v.rows[0]!.minutes).toBe(30);
    expect((await put(teacher, 4 * 60)).json().message).toContain("日をまたぐ");

    const future = await mk(at("2026-12-14", "08:40")); // 9:10 終了予定、今は 9:00
    expect((await put(teacher, 10, future.id)).json().message).toContain("まだ来ていない");
    const absent = await mk(at("2026-12-12", "17:00"), { status: "ABSENT", absenceReportedAt: at("2026-12-12", "10:00") });
    expect((await put(teacher, 10, absent.id)).statusCode).toBe(409);
  });

  it("塾長は理由を付けて直せる。直した授業は講師が延長時間を変えられない。自動に戻せる", async () => {
    const l = await mk(at("2026-12-13", "20:00"));
    const put = (body: object) => admin("PUT", `/api/admin/attendance/${l.id}`, body);
    expect((await put({ minutes: 60, reason: "" })).json().message).toContain("理由");
    expect((await put({ minutes: 60, reason: "通信不良で延長" })).statusCode).toBe(200);
    let v = (await admin("GET", "/api/admin/attendance?from=2026-12-01&to=2026-12-31")).json() as AttendanceView;
    expect(v.rows[0]).toMatchObject({ minutes: 60, autoMinutes: 30, adminMinutes: 60, adminReason: "通信不良で延長" });
    expect(v.totals.find((t) => t.teacherCode === "101")).toMatchObject({ minutes: 60, adminEditCount: 1 });
    expect(v.totals.find((t) => t.teacherCode === "102")).toMatchObject({ minutes: 0, lessonCount: 0 });
    expect((await teacher("PUT", `/api/teacher/reflections/${l.id}`, { understanding: null, comment: "", handover: "", report: "", extensionMinutes: 15 })).json().message).toContain("塾長が勤怠を直した");
    expect((await put({ minutes: null })).statusCode).toBe(200);
    v = (await admin("GET", "/api/admin/attendance?from=2026-12-01&to=2026-12-31")).json() as AttendanceView;
    expect(v.rows[0]).toMatchObject({ minutes: 30, adminMinutes: null, adminReason: "" });
  });

  it("CSV: 明細と講師ごとの合計（BOM付きUTF-8）", async () => {
    const l = await mk(at("2026-12-13", "20:00"));
    await teacher("PUT", `/api/teacher/reflections/${l.id}`, { understanding: null, comment: "", handover: "", report: "", extensionMinutes: 10 });
    await mk(at("2026-12-12", "17:00"), { status: "ABSENT", absenceReportedAt: at("2026-12-11", "10:00") });
    const detail = await admin("GET", "/api/admin/attendance.csv?from=2026-12-01&to=2026-12-31&type=detail");
    expect(detail.headers["content-type"]).toContain("text/csv");
    expect(detail.body.startsWith("﻿日付,開始,予定終了,実際の終了,講師コード")).toBe(true);
    const lines = detail.body.trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("2026-12-12,17:00,17:30,,101,佐藤 一郎,01,山田 花子,数学,リフレクション,欠席,欠席（減らす）,30,0,0,,0,");
    expect(lines[2]).toContain("2026-12-13,20:00,20:30,20:40,101");
    expect(lines[2]).toContain(",30,10,40,,40,");
    const sum = await admin("GET", "/api/admin/attendance.csv?from=2026-12-01&to=2026-12-31&type=summary");
    expect(sum.body).toContain("2026-12-01〜2026-12-31,101,佐藤 一郎,1,40,0:40,10,0");
    expect(sum.body).toContain(",102,鈴木 二郎,0,0,0:00,0,0");
  });
});
