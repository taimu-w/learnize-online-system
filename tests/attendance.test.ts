import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, userClient, TEST_BIRTH } from "./helpers.js";
import { jstDateTime } from "../src/shared/time.js";
import { getOrCreateWeek } from "../src/server/admin/weeks.js";
import { computeAttendance } from "../src/server/attendance/service.js";
import { prevStudentLeftAt, roomTimes } from "../src/server/attendance/room-times.js";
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
  it("特別授業は欠席しても減らさない。取消は0分。管理者の修正が優先", () => {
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

  it("講師は振り返りで延長時間を入れる。勤怠タブでは入れられない。日をまたぐ延長・未来・他人の授業・欠席は入れられない", async () => {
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

  it("管理者は理由を付けて直せる。直した授業は講師が延長時間を変えられない。自動に戻せる", async () => {
    const l = await mk(at("2026-12-13", "20:00"));
    const put = (body: object) => admin("PUT", `/api/admin/attendance/${l.id}`, body);
    expect((await put({ minutes: 60, reason: "" })).json().message).toContain("理由");
    expect((await put({ minutes: 60, reason: "通信不良で延長" })).statusCode).toBe(200);
    let v = (await admin("GET", "/api/admin/attendance?from=2026-12-01&to=2026-12-31")).json() as AttendanceView;
    expect(v.rows[0]).toMatchObject({ minutes: 60, autoMinutes: 30, adminMinutes: 60, adminReason: "通信不良で延長" });
    expect(v.totals.find((t) => t.teacherCode === "101")).toMatchObject({ minutes: 60, adminEditCount: 1 });
    expect(v.totals.find((t) => t.teacherCode === "102")).toMatchObject({ minutes: 0, lessonCount: 0 });
    expect((await teacher("PUT", `/api/teacher/reflections/${l.id}`, { understanding: null, comment: "", handover: "", report: "", extensionMinutes: 15 })).json().message).toContain("管理者が勤怠を直した");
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
    expect(detail.body.startsWith("﻿日付,開始,予定終了,実際の開始,開始の遅れ（分）,実際の終了,延長の記録,講師コード")).toBe(true);
    const lines = detail.body.trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("2026-12-12,17:00,17:30,,,,,101,佐藤 一郎,01,山田 花子,数学,リフレクション,欠席,欠席（減らす）,30,0,0,,0,");
    expect(lines[2]).toContain("2026-12-13,20:00,20:30,,,20:40,講師の入力,101");
    expect(lines[2]).toContain(",30,10,40,,40,");
    const sum = await admin("GET", "/api/admin/attendance.csv?from=2026-12-01&to=2026-12-31&type=summary");
    expect(sum.body).toContain("2026-12-01〜2026-12-31,101,佐藤 一郎,1,40,0:40,10,0");
    expect(sum.body).toContain(",102,鈴木 二郎,0,0,0:00,0,0");
  });
});

describe("ルームの入退室から延長を自動で決める（Q41）", () => {
  const lesson = { startAt: at("2026-12-14", "17:00"), endAt: at("2026-12-14", "17:30") };
  const v = (role: "STUDENT" | "TEACHER" | "ADMIN", from: string, to: string | null) => ({
    role,
    enteredAt: at("2026-12-14", from),
    leftAt: to ? at("2026-12-14", to) : null,
  });
  const now = at("2026-12-14", "23:00");

  it("予定どおり: 遅れも延長もなし。早く入った分は数えない", () => {
    const r = roomTimes(lesson, [v("TEACHER", "16:55", "17:30"), v("STUDENT", "16:57", "17:29")], now)!;
    expect(r).toMatchObject({ delayMinutes: 0, extensionMinutes: 0, ongoing: false });
    expect(r.actualStartAt).toEqual(at("2026-12-14", "17:00"));
  });

  it("生徒が残った分が延長（講師が先に出たら、講師が出たところまで）", () => {
    expect(roomTimes(lesson, [v("TEACHER", "16:58", "17:45"), v("STUDENT", "16:59", "17:42")], now)).toMatchObject({ extensionMinutes: 12 });
    expect(roomTimes(lesson, [v("TEACHER", "16:58", "17:36"), v("STUDENT", "16:59", "17:50")], now)).toMatchObject({ extensionMinutes: 6 });
  });

  it("前の授業が延びて講師が遅れて来た: 遅れた分は延長に数えない", () => {
    // 講師は 17:10 に入室（前の授業が10分延びた）。授業は 17:10〜17:40 → 延長なし
    const r = roomTimes(lesson, [v("STUDENT", "16:58", "17:40"), v("TEACHER", "17:10", "17:40")], now)!;
    expect(r).toMatchObject({ delayMinutes: 10, extensionMinutes: 0 });
    // さらに 5分 長引いた
    expect(roomTimes(lesson, [v("STUDENT", "16:58", "17:45"), v("TEACHER", "17:10", "17:46")], now)).toMatchObject({ delayMinutes: 10, extensionMinutes: 5 });
  });

  it("生徒が遅れて来ても、開始は講師がいた時刻（前の授業が予定どおりのとき）", () => {
    const r = roomTimes(lesson, [v("TEACHER", "16:58", "17:31"), v("STUDENT", "17:08", "17:31")], now)!;
    expect(r.actualStartAt).toEqual(at("2026-12-14", "17:00"));
    expect(r).toMatchObject({ delayMinutes: 0, extensionMinutes: 1 });
  });

  it("前の授業が延びたとき: 前の生徒の退室の1分後に始まる（講師がいれば）。講師が後から来たら来た時刻", () => {
    const prevLeft = at("2026-12-14", "17:10");
    // 講師は 17:09 にはもう移っていた → 17:11 開始
    const r = roomTimes(lesson, [v("TEACHER", "17:09", "17:45"), v("STUDENT", "16:58", "17:45")], now, prevLeft)!;
    expect(r.actualStartAt).toEqual(at("2026-12-14", "17:11"));
    expect(r).toMatchObject({ delayMinutes: 11, extensionMinutes: 4 });
    // 講師が 17:13 に来た → 17:13 開始
    expect(roomTimes(lesson, [v("TEACHER", "17:13", "17:45"), v("STUDENT", "16:58", "17:45")], now, prevLeft)!.actualStartAt).toEqual(at("2026-12-14", "17:13"));
  });

  it("前の授業が延びたか: 同じ講師の、直前に終わる授業の生徒が予定の終わりより後に出たとき", () => {
    const prev = { id: "p", teacherId: "t", startAt: at("2026-12-14", "16:30"), endAt: at("2026-12-14", "17:00") };
    const me = { id: "m", teacherId: "t", startAt: at("2026-12-14", "17:00") };
    expect(prevStudentLeftAt(me, [{ ...prev, visits: [v("STUDENT", "16:30", "17:10")] }], now)).toEqual(at("2026-12-14", "17:10"));
    // 予定どおりに出た・ほかの講師の授業 → null
    expect(prevStudentLeftAt(me, [{ ...prev, visits: [v("STUDENT", "16:30", "16:59")] }], now)).toBeNull();
    expect(prevStudentLeftAt(me, [{ ...prev, teacherId: "x", visits: [v("STUDENT", "16:30", "17:10")] }], now)).toBeNull();
    // まだ前の生徒がいる → 今
    expect(prevStudentLeftAt(me, [{ ...prev, visits: [v("STUDENT", "16:30", null)] }], at("2026-12-14", "17:05"))).toEqual(at("2026-12-14", "17:05"));
  });

  it("API: 前の授業が延びた分は、次の授業の開始の遅れになる（延長に二重に数えない）", async () => {
    clock.set(at("2026-12-14", "20:00"));
    const a = await mk(at("2026-12-14", "16:30"));
    const b = await mk(at("2026-12-14", "17:00"));
    await db.lesson.update({ where: { id: a.id }, data: { endAt: at("2026-12-14", "17:00") } });
    await db.lessonRoomVisit.createMany({
      data: [
        { lessonId: a.id, userId: ids.t1, role: "TEACHER", enteredAt: at("2026-12-14", "16:29"), leftAt: at("2026-12-14", "17:10") },
        { lessonId: a.id, userId: ids.s1, role: "STUDENT", enteredAt: at("2026-12-14", "16:29"), leftAt: at("2026-12-14", "17:10") },
        { lessonId: b.id, userId: ids.t1, role: "TEACHER", enteredAt: at("2026-12-14", "17:10"), leftAt: at("2026-12-14", "17:45") },
        { lessonId: b.id, userId: ids.s1, role: "STUDENT", enteredAt: at("2026-12-14", "16:58"), leftAt: at("2026-12-14", "17:45") },
      ],
    });
    const view = (await admin("GET", "/api/admin/attendance?from=2026-12-14&to=2026-12-14")).json() as AttendanceView;
    const ra = view.rows.find((r) => r.lessonId === a.id)!;
    const rb = view.rows.find((r) => r.lessonId === b.id)!;
    expect(ra).toMatchObject({ extensionMinutes: 10, minutes: 40 });
    expect(rb).toMatchObject({ delayMinutes: 11, extensionMinutes: 4 });
    expect(rb.actualStartAt).toBe(at("2026-12-14", "17:11").toISOString());
  });

  it("途中で切れて入り直しても、最後にそろっていた時刻まで。管理者は数えない", () => {
    const r = roomTimes(
      lesson,
      [v("TEACHER", "17:00", "17:50"), v("STUDENT", "17:00", "17:12"), v("STUDENT", "17:13", "17:38"), v("ADMIN", "17:00", "18:30")],
      now,
    );
    expect(r).toMatchObject({ delayMinutes: 0, extensionMinutes: 8 });
  });

  it("講師と生徒がそろわなければ null（講師の入力を使う）", () => {
    expect(roomTimes(lesson, [v("TEACHER", "17:00", "17:30")], now)).toBeNull();
    expect(roomTimes(lesson, [v("TEACHER", "16:00", "16:30"), v("STUDENT", "16:10", "16:20")], now)).toBeNull();
  });

  it("勤怠: ルームの記録があれば講師の入力より先に使う", () => {
    const base = { ...lesson, kind: "REFLECTION" as const, status: "CONFIRMED" as const, absenceReportedAt: null, attendance: { actualEndAt: at("2026-12-14", "18:00"), adminMinutes: null } };
    const room = roomTimes(lesson, [v("STUDENT", "16:58", "17:45"), v("TEACHER", "17:10", "17:46")], now);
    expect(computeAttendance(base, room)).toMatchObject({ minutes: 35, extensionMinutes: 5, delayMinutes: 10, extensionSource: "ROOM" });
    expect(computeAttendance(base, null)).toMatchObject({ minutes: 60, extensionSource: "TEACHER" });
  });

  it("API: 勤怠の明細と講師の振り返りに、ルームの記録からの延長が出る。講師の入力は使わない", async () => {
    clock.set(at("2026-12-14", "20:00"));
    const l = await mk(at("2026-12-14", "17:00"));
    await db.lessonRoomVisit.createMany({
      data: [
        { lessonId: l.id, userId: ids.s1, role: "STUDENT", enteredAt: at("2026-12-14", "16:58"), leftAt: at("2026-12-14", "17:52") },
        { lessonId: l.id, userId: ids.t1, role: "TEACHER", enteredAt: at("2026-12-14", "17:07"), leftAt: at("2026-12-14", "17:53") },
      ],
    });
    const view = (await admin("GET", "/api/admin/attendance?from=2026-12-14&to=2026-12-14")).json() as AttendanceView;
    expect(view.rows[0]).toMatchObject({ delayMinutes: 7, extensionMinutes: 15, minutes: 45, extensionSource: "ROOM" });
    expect(view.rows[0]!.actualEndAt).toBe(at("2026-12-14", "17:52").toISOString());
    const put = await teacher("PUT", `/api/teacher/reflections/${l.id}`, { understanding: null, comment: "よくできた", handover: "", report: "", extensionMinutes: 60 });
    expect(put.statusCode).toBe(200);
    expect(await db.lessonAttendance.findUnique({ where: { lessonId: l.id } })).toBeNull();
    const list = (await teacher("GET", "/api/reflections?mine=1")).json() as { items: { lessonId: string; extension: unknown }[] };
    expect(list.items.find((i) => i.lessonId === l.id)!.extension).toMatchObject({ minutes: 15, locked: true, source: "ROOM", delayMinutes: 7 });
  });
});
