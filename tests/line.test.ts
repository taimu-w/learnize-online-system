import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { adminClient, fakeClock, resetData, userClient } from "./helpers.js";
import { createDb } from "../src/server/db.js";
import { buildApp } from "../src/server/app.js";
import { emailNotifier } from "../src/server/notify/email-notifier.js";
import { deliverPending } from "../src/server/notify/outbox.js";
import { memoryMailer } from "../src/server/notify/mailer.js";
import { cleanSecret, memoryLine, lineApiClient, lineFromEnv, retryKeyOf } from "../src/server/line/client.js";
import { MSG } from "../src/server/line/link.js";
import { enqueueReminders } from "../src/server/jobs/reminders.js";
import { getOrCreateWeek } from "../src/server/admin/weeks.js";
import { jstDateTime } from "../src/shared/time.js";
import type { MyLineView } from "../src/shared/line-types.js";
import type { MyNotifyPrefsView } from "../src/shared/notify-prefs.js";

const db = createDb(process.env.TEST_DATABASE_URL!);
const clock = fakeClock();
const line = memoryLine();
const app = await buildApp({ db, clock, line, notifier: emailNotifier(db, { clock }) });
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const at = (d: string, t: string) => jstDateTime(d, t);
type Client = Awaited<ReturnType<typeof userClient>>;
let student: Client, teacher: Client;
let admin: Awaited<ReturnType<typeof adminClient>>;
let ids: Record<string, string>;
const logs = () => db.notificationLog.findMany({ orderBy: { createdAt: "asc" } });

/** LINE からの Webhook を、署名付きで送る */
const webhook = (events: object[], secret = line.secret) => {
  const body = JSON.stringify({ destination: "Uxxx", events });
  const sig = createHmac("sha256", secret).update(body).digest("base64");
  return app.inject({ method: "POST", url: "/api/line/webhook", payload: body, headers: { "content-type": "application/json", "x-line-signature": sig } });
};
const textEvent = (userId: string, text: string) => ({ type: "message", replyToken: `rt-${text}`, source: { type: "user", userId }, message: { type: "text", text } });

/** アプリでコードを出して、LINE からそのコードを送る */
async function link(c: Client | typeof admin, lineUserId: string) {
  const { code } = (await c("POST", "/api/line/code", {})).json() as { code: string };
  await webhook([textEvent(lineUserId, code)]);
}

beforeEach(async () => {
  clock.set(new Date("2026-12-14T09:00:00+09:00"));
  line.pushed.length = 0;
  line.replied.length = 0;
  line.fail.clear();
  const base = await resetData(db);
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  await db.assignment.create({ data: { studentId: base.student.id, subjectId: math.id, teacherId: base.teacher.id } });
  const week = await getOrCreateWeek(db, "2026-12-14");
  ids = { s1: base.student.id, t1: base.teacher.id, math: math.id, week: week.id };
  const mk = (startAt: Date) =>
    db.lesson.create({ data: { weekId: week.id, startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), studentId: ids.s1, subjectId: math.id, teacherId: ids.t1 } });
  ids.today = (await mk(at("2026-12-14", "17:00"))).id;
  ids.tomorrow = (await mk(at("2026-12-15", "17:00"))).id;
  admin = await adminClient(app);
  student = await userClient(app, "01");
  teacher = await userClient(app, "101");
});

describe("LINE 連携", () => {
  it("コードを出して LINE から送ると連携される。返事はアプリの名前で", async () => {
    let me = (await student("GET", "/api/line/me")).json() as MyLineView;
    expect(me).toMatchObject({ configured: true, linked: false, code: null });
    const res = await student("POST", "/api/line/code", {});
    const { code, expiresAt } = res.json();
    expect(code).toMatch(/^\d{6}$/);
    expect(new Date(expiresAt).getTime() - clock().getTime()).toBe(30 * 60_000);
    // 全角の数字でも受け付ける
    const zen = code.replace(/\d/g, (d: string) => String.fromCharCode(d.charCodeAt(0) + 0xfee0));
    expect((await webhook([textEvent("U-student", zen)])).statusCode).toBe(200);
    expect(line.replied.at(-1)!.text).toBe(MSG.linked("山田 花子"));
    me = (await student("GET", "/api/line/me")).json();
    expect(me).toMatchObject({ linked: true, code: null });
    // 同じコードは2度使えない
    await webhook([textEvent("U-other", code)]);
    expect(line.replied.at(-1)!.text).toBe(MSG.wrongCode);
  });

  it("署名が違えば受け付けない。期限切れのコードは使えない。間違いが続くと受け付けない", async () => {
    expect((await webhook([], "wrong-secret")).statusCode).toBe(401);
    const { code } = (await student("POST", "/api/line/code", {})).json();
    clock.advance(31 * 60_000);
    await webhook([textEvent("U-student", code)]);
    expect(line.replied.at(-1)!.text).toBe(MSG.wrongCode);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.s1 } })).lineUserId).toBeNull();

    for (let i = 0; i < 5; i++) await webhook([textEvent("U-bad", "000000")]);
    const fresh = (await student("POST", "/api/line/code", {})).json().code;
    await webhook([textEvent("U-bad", fresh)]);
    expect(line.replied.at(-1)!.text).toBe(MSG.tooMany);
  });

  it("友だち追加で案内、ブロックで連携が外れる。アプリから解除もできる", async () => {
    await webhook([{ type: "follow", replyToken: "rt-f", source: { type: "user", userId: "U-student" } }]);
    expect(line.replied.at(-1)!.text).toBe(MSG.guide);
    await link(student, "U-student");
    await webhook([{ type: "unfollow", source: { type: "user", userId: "U-student" } }]);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.s1 } })).lineUserId).toBeNull();
    await link(student, "U-student");
    expect((await student("DELETE", "/api/line/link")).statusCode).toBe(200);
    expect(((await student("GET", "/api/line/me")).json() as MyLineView).linked).toBe(false);
  });

  it("同じ LINE で別の人のコードを送ると、付け替わる。管理者は連携の状況を見て外せる", async () => {
    await link(student, "U-same");
    await link(teacher, "U-same");
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.s1 } })).lineUserId).toBeNull();
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.t1 } })).lineUserId).toBe("U-same");
    const v = (await admin("GET", "/api/admin/line")).json();
    expect(v.users.map((u: { loginCode: string; linked: boolean }) => `${u.loginCode}:${u.linked}`)).toEqual(["01:false", "101:true"]);
    await admin("DELETE", `/api/admin/line/${ids.t1}`);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.t1 } })).lineUserId).toBeNull();
  });
});

describe("LINE 通知の振り分け", () => {
  it("確定: 連携した人は LINE、していない人はメール", async () => {
    await link(student, "U-student");
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: "2026-12-14" });
    const l = await logs();
    expect(l.map((x) => `${x.channel}:${x.toEmail}`).sort()).toEqual(["EMAIL:teacher101@example.com", "LINE:student01@example.com"]);
    const mailer = memoryMailer();
    expect(await deliverPending(db, mailer, clock(), line)).toBe(2);
    expect(line.pushed).toHaveLength(1);
    expect(line.pushed[0]!.to).toBe("U-student");
    expect(line.pushed[0]!.text.startsWith("【日程確定】12/14（月）からの週の授業\n\n山田 花子さん")).toBe(true);
    expect(line.pushed[0]!.text).toContain("※このメッセージは");
    expect(line.pushed[0]!.retryKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(mailer.sent.map((m) => m.to)).toEqual(["teacher101@example.com"]);
  });

  it("確定後の変更: 当日の授業は LINE、翌日以降はメール", async () => {
    await link(student, "U-student");
    await link(teacher, "U-teacher");
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: "2026-12-14" });
    await db.notificationLog.deleteMany();
    await admin("DELETE", `/api/admin/lessons/${ids.tomorrow}`);
    expect((await logs()).map((x) => x.channel)).toEqual(["EMAIL", "EMAIL"]);
    await db.notificationLog.deleteMany();
    await admin("DELETE", `/api/admin/lessons/${ids.today}`);
    expect((await logs()).map((x) => x.channel)).toEqual(["LINE", "LINE"]);
  });

  it("欠席連絡: 講師と管理者へ（LINE 連携なら LINE。管理者はメールアドレスが空でも LINE で届く）", async () => {
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: "2026-12-14" });
    await db.notificationLog.deleteMany();
    await link(teacher, "U-teacher");
    await link(admin, "U-admin");
    clock.set(new Date("2026-12-14T16:30:00+09:00"));
    await student("POST", `/api/student/lessons/${ids.today}/absence`, {});
    const l = await logs();
    expect(l.map((x) => `${x.kind}:${x.channel}:${x.toLineUserId}`).sort()).toEqual(["ABSENCE_REPORTED:LINE:U-admin", "ABSENCE_REPORTED:LINE:U-teacher"]);
    expect(l[0]!.subject).toBe("【欠席連絡】12/14（月）17:00 数学 山田 花子");
    expect(l[0]!.body).toContain("直前の欠席");
  });

  it("欠席連絡: 連携していなければメール（管理者はメールアドレスがあるときだけ）", async () => {
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: "2026-12-14" });
    await db.notificationLog.deleteMany();
    await student("POST", `/api/student/lessons/${ids.tomorrow}/absence`, {});
    const l = await logs();
    expect(l.map((x) => `${x.channel}:${x.toEmail}`)).toEqual(["EMAIL:teacher101@example.com"]);
    expect(l[0]!.body).not.toContain("直前の欠席");
  });

  it("催促は LINE、授業のリマインドはメールだけ", async () => {
    await link(teacher, "U-teacher");
    await enqueueReminders(db, new Date("2026-12-19T10:00:00+09:00"));
    expect((await logs()).map((x) => `${x.kind}:${x.channel}`)).toEqual(["TEACHER_REMINDER:LINE"]);
    await db.notificationLog.deleteMany();
    await db.lesson.updateMany({ data: { status: "CONFIRMED" } });
    for (const studentId of [ids.s1]) await db.studentSubmission.create({ data: { weekId: ids.week, studentId, submittedAt: new Date() } });
    await enqueueReminders(db, new Date("2026-12-14T08:00:00+09:00"));
    expect((await logs()).every((x) => x.channel === "EMAIL")).toBe(true);
  });

  it("月の上限などで LINE に送れないときはメールで送り直す。一時的な不調は3回まで試す", async () => {
    await link(student, "U-student");
    await link(teacher, "U-teacher");
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: "2026-12-14" });
    line.fail.set("U-student", 429);
    line.fail.set("U-teacher", 500);
    const mailer = memoryMailer();
    const warned: string[] = [];
    await deliverPending(db, mailer, clock(), line, (m) => warned.push(m));
    expect(warned.some((m) => m.includes("LINE で送れませんでした") && m.includes("429"))).toBe(true);
    let l = await logs();
    const s = l.find((x) => x.userId === ids.s1)!;
    expect(s).toMatchObject({ channel: "EMAIL", status: "SENT" });
    expect(s.error).toContain("LINE で送れなかったため、メールで送ります");
    expect(l.find((x) => x.userId === ids.t1)).toMatchObject({ channel: "LINE", status: "PENDING", attempts: 1 });
    await deliverPending(db, mailer, clock(), line);
    await deliverPending(db, mailer, clock(), line);
    l = await logs();
    expect(l.find((x) => x.userId === ids.t1)).toMatchObject({ channel: "EMAIL", status: "SENT" });
    expect(mailer.sent.map((m) => m.to).sort()).toEqual(["student01@example.com", "teacher101@example.com"]);
  });
});

describe("通知の受け取り方（本人が決める）", () => {
  const prefs = (c: Client) => c("GET", "/api/me/notify-prefs").then((r) => r.json() as MyNotifyPrefsView);
  const save = (c: Client, p: object, reset = false) => c("PUT", "/api/me/notify-prefs", { prefs: p, reset });

  it("はじめは塾の決まり。生徒には欠席連絡の行が無く、講師には未提出の連絡の行が無い", async () => {
    const sv = await prefs(student);
    expect(sv.lineLinked).toBe(false);
    expect(sv.rows.find((r) => r.key === "WEEK_CONFIRMED")).toMatchObject({ email: false, line: true, changed: false });
    expect(sv.rows.find((r) => r.key === "BEFORE_LESSON")).toMatchObject({ email: true, line: false });
    expect(sv.rows.map((r) => r.key)).not.toContain("ABSENCE");
    expect((await prefs(teacher)).rows.map((r) => r.key)).not.toContain("NO_SUBMISSION_NOTICE");
    expect((await save(student, { UNKNOWN: { email: true, line: true } })).statusCode).toBe(400);
  });

  it("両方 OFF なら送らない。両方 ON なら LINE とメールの両方。LINE だけでも未連携ならメール", async () => {
    await link(student, "U-student");
    expect((await save(student, { WEEK_CONFIRMED: { email: true, line: true } })).statusCode).toBe(200);
    await save(teacher, { WEEK_CONFIRMED: { email: false, line: false } });
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: "2026-12-14" });
    expect((await logs()).map((x) => `${x.channel}:${x.toEmail}`).sort()).toEqual(["EMAIL:student01@example.com", "LINE:student01@example.com"]);
    const mailer = memoryMailer();
    expect(await deliverPending(db, mailer, clock(), line)).toBe(2);
    expect(line.pushed).toHaveLength(1);
    expect(mailer.sent).toHaveLength(1);

    // 講師が確定を LINE だけにして、まだ連携していない → メールで届く
    await save(teacher, { WEEK_CONFIRMED: { email: false, line: true } });
    await db.notificationLog.deleteMany();
    await db.week.update({ where: { id: ids.week }, data: { status: "OPEN" } });
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: "2026-12-14" });
    expect((await logs()).filter((x) => x.toEmail === "teacher101@example.com").map((x) => x.channel)).toEqual(["EMAIL"]);
  });

  it("メールの通知は LINE に変えられない。LINE の通知はメールに変えられ、OFF にもできる。はじめの設定に戻せる", async () => {
    await link(teacher, "U-teacher");
    const r = await save(teacher, { BEFORE_LESSON: { email: false, line: true } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe("LINE_NOT_ALLOWED");
    expect((await prefs(teacher)).rows.find((x) => x.key === "BEFORE_LESSON")).toMatchObject({ email: true, line: false, lineAllowed: false, changed: false });
    // 前に保存されていても LINE では送らない
    await db.user.update({ where: { id: ids.t1 }, data: { notifyPrefs: { BEFORE_LESSON: { email: true, line: true } } } });
    await db.lesson.updateMany({ data: { status: "CONFIRMED" } });
    await db.studentSubmission.create({ data: { weekId: ids.week, studentId: ids.s1, submittedAt: new Date() } });
    await enqueueReminders(db, new Date("2026-12-14T16:30:00+09:00"));
    expect((await logs()).filter((x) => x.kind === "BEFORE_LESSON").every((x) => x.channel === "EMAIL")).toBe(true);
    await db.notificationLog.deleteMany();

    // 催促（LINE の通知）をメールに
    expect((await save(teacher, { SUBMISSION_REMINDER: { email: true, line: false } })).statusCode).toBe(200);
    expect((await prefs(teacher)).rows.find((x) => x.key === "SUBMISSION_REMINDER")).toMatchObject({ email: true, line: false, lineAllowed: true, changed: true });
    await enqueueReminders(db, new Date("2026-12-19T10:00:00+09:00"));
    expect((await logs()).map((x) => `${x.kind}:${x.channel}`)).toEqual(["TEACHER_REMINDER:EMAIL"]);
    // OFF に
    await db.notificationLog.deleteMany();
    await save(teacher, { SUBMISSION_REMINDER: { email: false, line: false } });
    expect(await enqueueReminders(db, new Date("2026-12-19T10:01:00+09:00"))).toBe(0);
    await save(teacher, {}, true);
    expect((await prefs(teacher)).rows.every((x) => !x.changed)).toBe(true);
  });

  it("塾長あての欠席連絡は、塾長（管理者のトップの講師）の受け取り方に従う", async () => {
    await db.user.update({ where: { id: ids.t1 }, data: { isAdmin: true } });
    await db.appSettings.update({ where: { id: 1 }, data: { headAdminId: ids.t1 } });
    await save(teacher, { ABSENCE: { email: false, line: false } });
    await admin("POST", "/api/admin/schedule/confirm", { weekStart: "2026-12-14" });
    await db.notificationLog.deleteMany();
    await student("POST", `/api/student/lessons/${ids.tomorrow}/absence`, {});
    expect(await logs()).toHaveLength(0);
  });
});

describe("LINE の API", () => {
  it("push は宛先・本文・retryKey を送る。409（送信済み）は成功として扱う", async () => {
    const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
    let status = 200;
    const client = lineApiClient({ channelSecret: "s", accessToken: "tok" }, async (url, init) => {
      calls.push({ url, headers: init.headers, body: init.body });
      return { ok: status < 300, status, text: async () => JSON.stringify({ message: "x" }) };
    });
    await client.push("U1", "こんにちは", retryKeyOf("abc"));
    expect(calls[0]!.url).toBe("https://api.line.me/v2/bot/message/push");
    expect(calls[0]!.headers.Authorization).toBe("Bearer tok");
    expect(calls[0]!.headers["X-Line-Retry-Key"]).toBe(retryKeyOf("abc"));
    expect(JSON.parse(calls[0]!.body)).toEqual({ to: "U1", messages: [{ type: "text", text: "こんにちは" }] });
    status = 409;
    await client.push("U1", "x", retryKeyOf("abc"));
    status = 429;
    await expect(client.push("U1", "x", retryKeyOf("abc"))).rejects.toMatchObject({ status: 429, retryable: false });
    const body = Buffer.from('{"events":[]}');
    expect(client.verifySignature(body, createHmac("sha256", "s").update(body).digest("base64"))).toBe(true);
    expect(client.verifySignature(body, "AAAA")).toBe(false);
  });
});

describe("LINE の設定の確認", () => {
  it("値の前後の空白・改行・引用符は取り除く", () => {
    expect(cleanSecret('  "abc123"\n')).toBe("abc123");
    expect(cleanSecret("'abc'")).toBe("abc");
    expect(cleanSecret("   ")).toBeUndefined();
    expect(lineFromEnv({ LINE_CHANNEL_SECRET: " ", LINE_CHANNEL_ACCESS_TOKEN: "t" }).configured).toBe(false);
  });

  it("署名が合わなかったことを管理者の「設定を確かめる」に出す", async () => {
    await webhook([], "wrong-secret");
    let c = (await admin("GET", "/api/admin/line/check")).json();
    expect(c).toMatchObject({ configured: true, tokenOk: true, botName: "テスト塾" });
    expect(c.lastBadSignatureAt).not.toBeNull();
    clock.advance(60_000);
    await webhook([]);
    c = (await admin("GET", "/api/admin/line/check")).json();
    expect(c.lastOkWebhookAt > c.lastBadSignatureAt).toBe(true);
    expect((await teacher("GET", "/api/admin/line/check")).statusCode).toBe(403);
    // 設定の確認はシステム管理者（4桁）だけ。塾長（管理者権限を持つ講師）でも 403。連携の状況は見られる
    await db.user.update({ where: { id: ids.t1 }, data: { isAdmin: true } });
    await db.appSettings.update({ where: { id: 1 }, data: { headAdminId: ids.t1 } });
    expect((await teacher("GET", "/api/admin/line")).statusCode).toBe(200);
    expect((await teacher("GET", "/api/admin/line/check")).statusCode).toBe(403);
  });

  it("トークンの確認: 公式アカウントの情報が取れるか。シークレットの形も見る", async () => {
    const ok = lineApiClient({ channelSecret: "0123456789abcdef0123456789abcdef", accessToken: "tok" }, async (url, init) => {
      expect(url).toBe("https://api.line.me/v2/bot/info");
      expect(init.headers.Authorization).toBe("Bearer tok");
      return { ok: true, status: 200, text: async () => JSON.stringify({ displayName: "塾", basicId: "@abc" }) };
    });
    expect(await ok.diagnose()).toEqual({ configured: true, secretFormatOk: true, tokenOk: true, botName: "塾", basicId: "@abc" });
    const bad = lineApiClient({ channelSecret: "not-a-secret", accessToken: "tok" }, async () => ({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ message: "Authentication failed" }),
    }));
    expect(await bad.diagnose()).toMatchObject({ secretFormatOk: false, tokenOk: false, error: "アクセストークンが使えません（401）: Authentication failed" });
  });
});
