import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, TEST_BIRTH, userClient } from "./helpers.js";
import { fakeDaily } from "../src/server/rtc/daily.js";
import { jstDateTime } from "../src/shared/time.js";
import { emailNotifier } from "../src/server/notify/email-notifier.js";
import type { AdminSpecialView, MySpecialDto, SpecialJoinResult, SpecialRoomView } from "../src/shared/special-types.js";
import type { AttendanceView } from "../src/shared/attendance-types.js";

const daily = fakeDaily();
const { db, clock, app, notifier } = await setupTestApp({ daily: daily.provider });
const MIN = 60_000;
const START = jstDateTime("2026-12-20", "19:00");

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

let ids: { student: string; student2: string; teacher: string };
beforeEach(async () => {
  const { student, teacher } = await resetData(db);
  const s2 = await db.user.create({
    data: { role: "STUDENT", loginCode: "202", familyName: "田中", givenName: "次郎", familyNameKana: "たなか", givenNameKana: "じろう", email: "s2@example.com", birthDate: TEST_BIRTH, student: { create: { grade: "中学3年" } } },
  });
  ids = { student: student.id, student2: s2.id, teacher: teacher.id };
  notifier.events.length = 0;
  daily.tokens.length = 0;
  daily.rooms.clear();
  clock.set(jstDateTime("2026-12-15", "10:00"));
});

const input = (over: object = {}) => ({
  title: "冬期の確認テスト対策",
  subjectId: null,
  date: "2026-12-20",
  start: "19:00",
  end: "20:00",
  teacherId: ids.teacher,
  studentIds: [ids.student, ids.student2],
  note: "教科書を用意してください",
  ...over,
});

async function create(over: object = {}) {
  const admin = await adminClient(app);
  const r = await admin("POST", "/api/admin/specials", input(over));
  expect(r.statusCode).toBe(200);
  return r.json().id as string;
}

describe("特別授業の登録", () => {
  it("管理者が登録すると、講師と対象の生徒に知らせる", async () => {
    const id = await create();
    expect(notifier.events).toEqual([{ type: "SPECIAL_LESSON", kind: "ADDED", specialLessonId: id }]);
    const admin = await adminClient(app);
    const v: AdminSpecialView = (await admin("GET", "/api/admin/specials")).json();
    expect(v.lessons).toHaveLength(1);
    expect(v.lessons[0]!.students.map((s) => s.code)).toEqual(["201", "202"]);
    expect(v.dailyConfigured).toBe(true);
  });
  it("終了が開始より前・講師でない人は登録できない", async () => {
    const admin = await adminClient(app);
    expect((await admin("POST", "/api/admin/specials", input({ end: "18:00" }))).statusCode).toBe(409);
    expect((await admin("POST", "/api/admin/specials", input({ teacherId: ids.student }))).statusCode).toBe(409);
    expect((await admin("POST", "/api/admin/specials", input({ studentIds: [] }))).statusCode).toBe(400);
  });
  it("生徒・講師は登録できない", async () => {
    const st = await userClient(app, "201");
    expect((await st("POST", "/api/admin/specials", input())).statusCode).toBe(403);
  });
  it("変更で外れた生徒・前の講師も知らせる", async () => {
    const id = await create();
    const t2 = await db.user.create({ data: { role: "TEACHER", loginCode: "12", familyName: "鈴木", givenName: "二郎", familyNameKana: "すずき", givenNameKana: "じろう", email: "t2@example.com", birthDate: TEST_BIRTH } });
    const admin = await adminClient(app);
    const r = await admin("PUT", `/api/admin/specials/${id}`, input({ teacherId: t2.id, studentIds: [ids.student] }));
    expect(r.statusCode).toBe(200);
    expect(notifier.events.at(-1)).toEqual({ type: "SPECIAL_LESSON", kind: "CHANGED", specialLessonId: id, removedStudentIds: [ids.student2], previousTeacherId: ids.teacher });
  });
});

describe("生徒・講師のホーム", () => {
  it("対象の生徒と担当の講師にだけ出る。講師には対象の生徒が見える", async () => {
    await create({ studentIds: [ids.student] });
    const st: MySpecialDto[] = (await (await userClient(app, "201"))("GET", "/api/specials/mine")).json().lessons;
    expect(st).toHaveLength(1);
    expect(st[0]!.students).toBeNull();
    expect(st[0]!.canReportAbsence).toBe(true);
    const st2: MySpecialDto[] = (await (await userClient(app, "202"))("GET", "/api/specials/mine")).json().lessons;
    expect(st2).toHaveLength(0);
    const te: MySpecialDto[] = (await (await userClient(app, "11"))("GET", "/api/specials/mine")).json().lessons;
    expect(te[0]!.students).toEqual([{ name: "山田 花子", absent: false }]);
  });
  it("欠席の連絡は始まる前まで。1時間を切ると直前の欠席として知らせる", async () => {
    const id = await create();
    clock.set(new Date(START.getTime() - 30 * MIN));
    const st = await userClient(app, "201");
    const r = await st("POST", `/api/specials/${id}/absence`);
    expect(r.json()).toEqual({ ok: true, late: true });
    expect(notifier.events.at(-1)).toMatchObject({ type: "SPECIAL_ABSENCE", specialLessonId: id, studentId: ids.student, late: true });
    expect((await st("POST", `/api/specials/${id}/absence`)).statusCode).toBe(409);
    clock.set(START);
    expect((await (await userClient(app, "202"))("POST", `/api/specials/${id}/absence`)).statusCode).toBe(409);
  });
});

describe("特別授業のルーム（Daily）", () => {
  it("開始の少し前から入れる。講師は画面共有ができ、管理者はカメラを切って入る", async () => {
    const id = await create();
    const st = await userClient(app, "201");
    clock.set(new Date(START.getTime() - 30 * MIN));
    const before: SpecialRoomView = (await st("GET", `/api/specials/${id}/room`)).json();
    expect(before.state).toBe("before");
    expect(before.teacherName).toContain("佐藤");
    expect((await st("POST", `/api/specials/${id}/join`)).statusCode).toBe(409);

    clock.set(new Date(START.getTime() - 3 * MIN));
    const j: SpecialJoinResult = (await st("POST", `/api/specials/${id}/join`)).json();
    expect(j.url).toBe(`https://example.daily.co/learnize-${id}`);
    const te = await userClient(app, "11");
    expect((await te("POST", `/api/specials/${id}/join`)).statusCode).toBe(200);
    const admin = await adminClient(app);
    expect((await admin("POST", `/api/specials/${id}/join`)).statusCode).toBe(200);
    expect(daily.tokens.map((t) => [t.userName, t.owner, t.screenshare, t.videoOff])).toEqual([
      ["山田 花子", false, false, false],
      ["佐藤 一郎", true, true, false],
      ["管理者", false, false, true],
    ]);
    expect(daily.rooms.size).toBe(1);
  });
  it("対象でない人・欠席を連絡した生徒は入れない", async () => {
    const id = await create({ studentIds: [ids.student] });
    clock.set(new Date(START.getTime() - 120 * MIN));
    await (await userClient(app, "201"))("POST", `/api/specials/${id}/absence`);
    clock.set(START);
    expect((await (await userClient(app, "202"))("POST", `/api/specials/${id}/join`)).statusCode).toBe(403);
    const r = await (await userClient(app, "201"))("POST", `/api/specials/${id}/join`);
    expect(r.statusCode).toBe(409);
    expect(r.json().message).toContain("欠席");
  });
  it("Daily が設定されていなければ「準備中」", async () => {
    const other = await setupTestApp();
    try {
      const id = await create();
      clock.set(START);
      other.clock.set(START);
      const st = await userClient(other.app, "201");
      const v: SpecialRoomView = (await st("GET", `/api/specials/${id}/room`)).json();
      expect(v.dailyConfigured).toBe(false);
      expect((await st("POST", `/api/specials/${id}/join`)).statusCode).toBe(503);
    } finally {
      await other.app.close();
      await other.db.$disconnect();
    }
  });
  it("合図が途絶えたら、最後の合図の時刻で退室にする", async () => {
    const id = await create();
    clock.set(START);
    const st = await userClient(app, "201");
    const j: SpecialJoinResult = (await st("POST", `/api/specials/${id}/join`)).json();
    clock.advance(30_000);
    expect((await st("POST", `/api/specials/visits/${j.visitId}/heartbeat`)).json()).toEqual({ ok: true });
    clock.advance(5 * MIN);
    await st("GET", `/api/specials/${id}/room`);
    const v = await db.specialRoomVisit.findUniqueOrThrow({ where: { id: j.visitId } });
    expect(v.leftAt).toEqual(new Date(START.getTime() + 30_000));
  });
});

describe("特別授業の勤怠", () => {
  it("ルームの入退室から延長を入れる。生徒が欠席しても減らさない。取り消したら0分", async () => {
    const id = await create();
    const id2 = await create({ start: "21:00", end: "22:00" });
    // 講師は10分遅れて入り、80分後に生徒と一緒に出る
    clock.set(new Date(START.getTime() + 10 * MIN));
    const te = await userClient(app, "11");
    const st = await userClient(app, "201");
    const jt: SpecialJoinResult = (await te("POST", `/api/specials/${id}/join`)).json();
    const js: SpecialJoinResult = (await st("POST", `/api/specials/${id}/join`)).json();
    clock.advance(80 * MIN);
    await te("POST", `/api/specials/visits/${jt.visitId}/leave`);
    await st("POST", `/api/specials/visits/${js.visitId}/leave`);
    const admin = await adminClient(app);
    await admin("POST", `/api/admin/specials/${id2}/cancel`);
    clock.set(jstDateTime("2026-12-21", "10:00"));

    const v: AttendanceView = (await admin("GET", "/api/admin/attendance?from=2026-12-20&to=2026-12-20")).json();
    const [a, b] = v.rows;
    expect(a).toMatchObject({ lessonId: id, kind: "SPECIAL", specialLesson: true, rule: "DONE", delayMinutes: 10, extensionMinutes: 20, extensionSource: "ROOM", minutes: 80 });
    expect(a!.studentName).toBe("冬期の確認テスト対策（2人）");
    expect(b).toMatchObject({ lessonId: id2, rule: "CANCELLED", minutes: 0 });
    expect(v.totals[0]!.minutes).toBe(80);

    // 管理者が直す
    expect((await admin("PUT", `/api/admin/attendance/${id}`, { minutes: 70, reason: "確認のため" })).statusCode).toBe(200);
    const v2: AttendanceView = (await admin("GET", "/api/admin/attendance?from=2026-12-20&to=2026-12-20")).json();
    expect(v2.rows[0]).toMatchObject({ minutes: 70, adminMinutes: 70, adminReason: "確認のため" });
  });
});

describe("特別授業のお知らせ（メール）", () => {
  it("登録すると講師と対象の生徒にメールが入る", async () => {
    const notify = emailNotifier(db, { appUrl: "https://app.example.com", clock });
    const id = await create();
    await notify.notify({ type: "SPECIAL_LESSON", kind: "ADDED", specialLessonId: id });
    const out = await db.notificationLog.findMany({ orderBy: { createdAt: "asc" } });
    expect(out.map((n) => n.userId).sort()).toEqual([ids.student, ids.student2, ids.teacher].sort());
    expect(out[0]!.subject).toContain("特別授業");
  });
});
