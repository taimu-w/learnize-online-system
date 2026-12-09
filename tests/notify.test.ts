import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, fakeClock, resetData } from "./helpers.js";
import { createDb } from "../src/server/db.js";
import { buildApp } from "../src/server/app.js";
import { emailNotifier } from "../src/server/notify/email-notifier.js";
import { deliverPending } from "../src/server/notify/outbox.js";
import { memoryMailer, notConfiguredMailer } from "../src/server/notify/mailer.js";
import { enqueueReminders } from "../src/server/jobs/reminders.js";
import { getOrCreateWeek } from "../src/server/admin/weeks.js";
import { jstDateTime } from "../src/shared/time.js";

const db = createDb(process.env.TEST_DATABASE_URL!);
const clock = fakeClock();
const app = await buildApp({ db, clock, notifier: emailNotifier(db, { appUrl: "https://app.example.com", clock }) });
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const WEEK = "2026-12-14";
const at = (d: string, t: string) => jstDateTime(d, t);
let ids: Record<string, string>;
let admin: Awaited<ReturnType<typeof adminClient>>;
const logs = () => db.notificationLog.findMany({ orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  clock.set(new Date("2026-12-14T07:30:00+09:00"));
  const base = await resetData(db); // 生徒01 山田花子 / 講師101 佐藤一郎
  const t2 = await db.user.create({
    data: { role: "TEACHER", loginCode: "102", familyName: "鈴木", givenName: "二郎", familyNameKana: "すずき", givenNameKana: "じろう", email: "t2@example.com" },
  });
  const s2 = await db.user.create({
    data: { role: "STUDENT", loginCode: "02", familyName: "田中", givenName: "三子", familyNameKana: "たなか", givenNameKana: "みつこ", email: "s2@example.com", student: { create: {} } },
  });
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  await db.assignment.createMany({
    data: [
      { studentId: base.student.id, subjectId: math.id, teacherId: base.teacher.id },
      { studentId: base.student.id, subjectId: math.id, teacherId: t2.id },
      { studentId: s2.id, subjectId: math.id, teacherId: base.teacher.id },
    ],
  });
  const week = await getOrCreateWeek(db, WEEK);
  ids = { s1: base.student.id, s2: s2.id, t1: base.teacher.id, t2: t2.id, math: math.id, week: week.id };
  const lesson = (startAt: Date, studentId: string) =>
    db.lesson.create({ data: { weekId: week.id, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), studentId, subjectId: math.id, teacherId: ids.t1 } });
  ids.l1 = (await lesson(at("2026-12-14", "17:00"), ids.s1)).id;
  ids.l2 = (await lesson(at("2026-12-15", "18:00"), ids.s2)).id;
  admin = await adminClient(app);
});

describe("メール: 確定と確定後の変更", () => {
  it("確定すると、授業がある生徒・講師に1通ずつ。生徒には講師名を出さない", async () => {
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    const l = await logs();
    expect(l.map((x) => x.toEmail).sort()).toEqual(["s2@example.com", "student01@example.com", "teacher101@example.com"]);
    const s1 = l.find((x) => x.toEmail === "student01@example.com")!;
    expect(s1.subject).toBe("【日程確定】12/14（月）からの週の授業");
    expect(s1.body).toContain("12/14（月）17:00〜17:30 数学");
    expect(s1.body).not.toContain("佐藤");
    expect(s1.body).toContain("https://app.example.com");
    const t1 = l.find((x) => x.toEmail === "teacher101@example.com")!;
    expect(t1.body).toContain("（山田 花子）");
    expect(t1.body).toContain("（田中 三子）");

    const mailer = memoryMailer();
    expect(await deliverPending(db, mailer, clock())).toBe(3);
    expect(await deliverPending(db, mailer, clock())).toBe(0); // 二度送らない
    expect((await logs()).every((x) => x.status === "SENT" && x.sentAt)).toBe(true);
  });

  it("確定後の変更: 生徒・講師・塾長に。講師が替わったら前の講師にも", async () => {
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    await db.notificationLog.deleteMany();
    const s = (await admin("GET", "/api/admin/settings")).json();
    await admin("PUT", "/api/admin/settings", { ...s, adminEmail: "owner@example.com" });
    await admin("PATCH", `/api/admin/lessons/${ids.l1}`, {
      weekStart: WEEK,
      startAt: at("2026-12-14", "18:00").toISOString(),
      studentId: ids.s1,
      subjectId: ids.math,
      teacherId: ids.t2,
    });
    const l = await logs();
    expect(l.map((x) => x.toEmail).sort()).toEqual(["owner@example.com", "student01@example.com", "t2@example.com", "teacher101@example.com"]);
    const s1 = l.find((x) => x.toEmail === "student01@example.com")!;
    expect(s1.subject).toBe("【授業の変更】12/14（月）18:00");
    expect(s1.body).toContain("変更前: 12/14（月）17:00〜17:30 数学");
    expect(s1.body).toContain("変更後: 12/14（月）18:00〜18:30 数学");
    expect(s1.body).not.toMatch(/佐藤|鈴木/);
    expect(l.find((x) => x.toEmail === "teacher101@example.com")!.body).toContain("なくなりました");
    expect(l.find((x) => x.toEmail === "owner@example.com")!.body).toContain("講師: 鈴木 二郎");

    await db.notificationLog.deleteMany();
    await admin("DELETE", `/api/admin/lessons/${ids.l2}`);
    expect((await logs()).map((x) => x.subject)).toContain("【授業の取消】12/15（火）18:00");
  });

  it("塾長の宛先が空なら塾長には送らない。欠席連絡はメールを送らない", async () => {
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    await db.notificationLog.deleteMany();
    await admin("DELETE", `/api/admin/lessons/${ids.l2}`);
    expect((await logs()).map((x) => x.toEmail).sort()).toEqual(["s2@example.com", "teacher101@example.com"]);
  });

  it("Gmail 未設定なら送らずに記録。失敗は3回まで試す", async () => {
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    await deliverPending(db, notConfiguredMailer, clock());
    expect((await logs()).every((x) => x.status === "NOT_CONFIGURED")).toBe(true);

    await db.notificationLog.updateMany({ data: { status: "PENDING" } });
    const mailer = memoryMailer();
    mailer.fail.add("s2@example.com");
    for (let i = 0; i < 4; i++) await deliverPending(db, mailer, clock());
    const s2 = (await logs()).find((x) => x.toEmail === "s2@example.com")!;
    expect(s2).toMatchObject({ status: "FAILED", attempts: 3 });
    expect(mailer.sent).toHaveLength(2);
  });
});

describe("メール: 定時の通知", () => {
  const run = (iso: string) => enqueueReminders(db, new Date(iso));
  const kinds = async () => (await logs()).map((x) => `${x.kind}:${x.toEmail}`).sort();

  it("講師の催促は土曜10:00〜15:00、未提出で休みでない講師だけ。何度呼んでも1通", async () => {
    const next = await getOrCreateWeek(db, "2026-12-21");
    await db.teacherSubmission.create({ data: { weekId: next.id, teacherId: ids.t2, submittedAt: new Date() } });
    expect(await run("2026-12-19T09:59:00+09:00")).toBe(0);
    await run("2026-12-19T10:00:00+09:00");
    await run("2026-12-19T10:05:00+09:00");
    expect(await kinds()).toEqual(["TEACHER_REMINDER:teacher101@example.com"]);
    expect((await logs())[0]!.body).toContain("12/19（土）15:00までに");
    await db.notificationLog.deleteMany();
    expect(await run("2026-12-19T15:00:00+09:00")).toBe(0); // 締め切り後は送らない
  });

  it("生徒の催促・未提出の連絡: 提出済み・「今週は休み」・塾長の休みには送らない", async () => {
    const next = await getOrCreateWeek(db, "2026-12-21");
    await db.studentSubmission.create({ data: { weekId: next.id, studentId: ids.s2, submittedAt: new Date(), isOff: true } });
    await run("2026-12-20T15:00:00+09:00");
    expect(await kinds()).toEqual(["STUDENT_REMINDER:student01@example.com"]);
    await db.weekOff.create({ data: { weekId: next.id, userId: ids.s1 } });
    await run("2026-12-21T07:00:00+09:00");
    expect(await kinds()).toEqual(["STUDENT_REMINDER:student01@example.com"]); // 休みにしたので未提出連絡は無し
    await db.weekOff.deleteMany();
    await run("2026-12-21T07:01:00+09:00");
    const l = await logs();
    expect(l.map((x) => x.kind)).toContain("NO_SUBMISSION_NOTICE");
    expect(l.find((x) => x.kind === "NO_SUBMISSION_NOTICE")!.body).toContain("リフレクションしたい日があれば連絡してください");
  });

  it("当日の朝8:00と授業の30分前。確定の授業だけ（仮・欠席・取消には送らない）", async () => {
    // この週の予定は提出済みにしておく（未提出の連絡が混ざらないように）
    for (const studentId of [ids.s1, ids.s2]) await db.studentSubmission.create({ data: { weekId: ids.week, studentId, submittedAt: new Date() } });
    expect(await run("2026-12-14T08:00:00+09:00")).toBe(0); // まだ仮
    await db.lesson.updateMany({ data: { status: "CONFIRMED" } });
    expect(await run("2026-12-14T07:59:00+09:00")).toBe(0);
    await run("2026-12-14T08:00:00+09:00");
    expect(await kinds()).toEqual(["MORNING_REMINDER:student01@example.com", "MORNING_REMINDER:teacher101@example.com"]);
    const sm = (await logs()).find((x) => x.toEmail === "student01@example.com")!;
    expect(sm.body).toContain("17:00の授業 → 16:00まで");
    await run("2026-12-14T16:29:00+09:00");
    expect((await logs()).filter((x) => x.kind === "BEFORE_LESSON")).toHaveLength(0);
    await run("2026-12-14T16:30:00+09:00");
    await run("2026-12-14T16:45:00+09:00");
    expect((await logs()).filter((x) => x.kind === "BEFORE_LESSON")).toHaveLength(2);
    // 欠席の授業には送らない
    await db.lesson.update({ where: { id: ids.l2 }, data: { status: "ABSENT" } });
    await run("2026-12-15T08:00:00+09:00");
    await run("2026-12-15T17:40:00+09:00");
    expect((await logs()).filter((x) => x.toEmail === "s2@example.com")).toHaveLength(0);
  });
});

describe("通知のON・OFF", () => {
  it("種類ごとにメールをOFFにすると、その種類だけ記録も送信もしない（確定後の変更は追加・変更・取消をまとめて切り替え）", async () => {
    const s = (await admin("GET", "/api/admin/settings")).json();
    expect(s).toMatchObject({ emailEnabled: true, emailOffKinds: [], lineEnabled: false, lineOffKinds: [] });
    const res = await admin("PUT", "/api/admin/settings", { ...s, emailOffKinds: ["LESSON_CHANGE"] });
    expect(res.statusCode).toBe(200);
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    expect((await logs()).every((x) => x.kind === "WEEK_CONFIRMED")).toBe(true);
    await db.notificationLog.deleteMany();
    expect((await admin("DELETE", `/api/admin/lessons/${ids.l2}`)).statusCode).toBe(200);
    const patch = { weekStart: WEEK, startAt: at("2026-12-14", "18:00").toISOString(), studentId: ids.s1, subjectId: ids.math, teacherId: ids.t2 };
    expect((await admin("PATCH", `/api/admin/lessons/${ids.l1}`, patch)).statusCode).toBe(200);
    expect(await logs()).toHaveLength(0);
    // ONに戻すと送る
    await admin("PUT", "/api/admin/settings", { ...s, emailOffKinds: [] });
    expect((await admin("PATCH", `/api/admin/lessons/${ids.l1}`, { ...patch, teacherId: ids.t1 })).statusCode).toBe(200);
    expect((await logs()).map((x) => x.kind)).toContain("LESSON_CHANGED");
  });

  it("メール全体をOFFにすると何も送らない。送信待ちのものも送らずに「SWITCHED_OFF」", async () => {
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    expect(await logs()).toHaveLength(3);
    const s = (await admin("GET", "/api/admin/settings")).json();
    await admin("PUT", "/api/admin/settings", { ...s, emailEnabled: false });
    const mailer = memoryMailer();
    expect(await deliverPending(db, mailer, clock())).toBe(0);
    expect(mailer.sent).toHaveLength(0);
    expect((await logs()).every((x) => x.status === "SWITCHED_OFF")).toBe(true);
    await db.notificationLog.deleteMany();
    await db.lesson.updateMany({ data: { status: "CONFIRMED" } });
    expect(await enqueueReminders(db, new Date("2026-12-14T16:30:00+09:00"))).toBe(0);
    // 戻すと送る（種類ごとの設定は残る）
    await admin("PUT", "/api/admin/settings", { ...s, emailEnabled: true, emailOffKinds: ["MORNING_REMINDER", "NO_SUBMISSION_NOTICE"] });
    await enqueueReminders(db, new Date("2026-12-14T16:31:00+09:00"));
    expect((await logs()).map((x) => x.kind)).toEqual(["BEFORE_LESSON", "BEFORE_LESSON"]);
  });

  it("知らない種類は保存できない", async () => {
    const s = (await admin("GET", "/api/admin/settings")).json();
    expect((await admin("PUT", "/api/admin/settings", { ...s, lineOffKinds: ["UNKNOWN"] })).statusCode).toBe(400);
  });
});

describe("テストメール", () => {
  it("塾長のメールアドレスにすぐ送る。未設定や失敗は理由を返す", async () => {
    const mailer = memoryMailer();
    const app2 = await buildApp({ db, clock, mailer });
    const admin2 = await adminClient(app2);

    // 塾長のメールアドレスが空
    let res = await admin2("POST", "/api/admin/notifications/test", {});
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("NO_ADMIN_EMAIL");

    await db.appSettings.updateMany({ data: { adminEmail: "boss@example.com" } });
    res = await admin2("POST", "/api/admin/notifications/test", {});
    expect(res.statusCode).toBe(200);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.to).toBe("boss@example.com");
    expect((await admin2("GET", "/api/admin/notifications")).json().mailConfigured).toBe(true);

    mailer.fail.add("boss@example.com");
    res = await admin2("POST", "/api/admin/notifications/test", {});
    expect(res.statusCode).toBe(502);
    expect(res.json().message).toContain("送れませんでした");
    await app2.close();
  });

  it("メールが未設定なら送らない", async () => {
    await db.appSettings.updateMany({ data: { adminEmail: "boss@example.com" } });
    const res = await admin("POST", "/api/admin/notifications/test", {});
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("MAIL_NOT_CONFIGURED");
  });
});
