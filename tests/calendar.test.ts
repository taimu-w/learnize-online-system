import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetData, setupTestApp, TEST_BIRTH, userClient } from "./helpers.js";
import { jstDateTime } from "../src/shared/time.js";
import { buildIcs, foldLine, icsEscape } from "../src/server/calendar/ics.js";

const { db, clock, app } = await setupTestApp();
const at = (d: string, t: string) => jstDateTime(d, t);

type Client = Awaited<ReturnType<typeof userClient>>;
let student: Client, teacher: Client, other: Client;
let ids: Record<string, string>;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

beforeEach(async () => {
  clock.set(new Date("2026-12-14T08:00:00+09:00"));
  const base = await resetData(db);
  const s2 = await db.user.create({
    data: { role: "STUDENT", loginCode: "202", familyName: "生徒", givenName: "二", familyNameKana: "せいと", givenNameKana: "に", birthDate: TEST_BIRTH, student: { create: {} } },
  });
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  const mk = (startAt: Date, status: "TENTATIVE" | "CONFIRMED" | "ABSENT" | "CANCELLED", studentId = base.student.id) =>
    db.lesson.create({
      data: { startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), studentId, subjectId: math.id, teacherId: base.teacher.id, status },
    });
  const confirmed = await mk(at("2026-12-15", "18:00"), "CONFIRMED");
  await mk(at("2026-12-16", "18:00"), "TENTATIVE");
  await mk(at("2026-12-17", "18:00"), "ABSENT");
  await mk(at("2026-12-18", "18:00"), "CANCELLED");
  const otherLesson = await mk(at("2026-12-15", "19:00"), "CONFIRMED", s2.id);
  const sp = await db.specialLesson.create({
    data: {
      title: "冬期講習, 数学",
      subjectId: math.id,
      startAt: at("2026-12-20", "10:00"),
      endAt: at("2026-12-20", "12:00"),
      teacherId: base.teacher.id,
      note: "教科書を持ってくる",
      students: { create: [{ studentId: base.student.id }, { studentId: s2.id, absenceReportedAt: new Date() }] },
    },
  });
  await db.specialLesson.create({
    data: { title: "取り消した講習", startAt: at("2026-12-21", "10:00"), endAt: at("2026-12-21", "11:00"), teacherId: base.teacher.id, cancelledAt: new Date(), students: { create: [{ studentId: base.student.id }] } },
  });
  ids = { confirmed: confirmed.id, otherLesson: otherLesson.id, special: sp.id };
  student = await userClient(app, "201");
  teacher = await userClient(app, "11");
  other = await userClient(app, "202");
});

const issue = async (c: Client) => (await c("POST", "/api/me/calendar", {})).json().feedPath as string;
const feed = (path: string) => app.inject({ method: "GET", url: path, headers: { host: "app.example.com", "x-forwarded-proto": "https" } });
/** 折り返しを戻した .ics の文 */
const unfold = (s: string) => s.replace(/\r\n /g, "");

describe("カレンダーの購読 URL（iCal）", () => {
  it("発行するまでは null。発行すると URL ができ、ログインしなくても .ics が読める", async () => {
    expect((await student("GET", "/api/me/calendar")).json()).toEqual({ feedPath: null });
    const path = await issue(student);
    expect(path).toMatch(/^\/api\/calendar\/[A-Za-z0-9_-]{43}\.ics$/);
    expect((await student("GET", "/api/me/calendar")).json()).toEqual({ feedPath: path });
    const res = await feed(path);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/calendar");
    expect(res.body.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  });

  it("生徒: 確定した自分の授業と、欠席していない特別授業だけ。講師名は出さない", async () => {
    const ics = unfold((await feed(await issue(student))).body);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain(`UID:lesson-${ids.confirmed}@learnize`);
    expect(ics).toContain("DTSTART:20261215T090000Z"); // 18:00 日本時間
    expect(ics).toContain("SUMMARY:数学の授業\r\n");
    expect(ics).toContain(`UID:special-${ids.special}@learnize`);
    expect(ics).toContain("SUMMARY:特別授業: 冬期講習\\, 数学");
    expect(ics).toContain("教科書を持ってくる");
    expect(ics).toContain("https://app.example.com/student");
    expect(ics).not.toContain("佐藤");
    expect(ics).not.toContain("取り消した講習");
    expect(ics).not.toContain(ids.otherLesson);
  });

  it("講師: 自分の確定した授業（生徒名つき）と、取り消していない特別授業", async () => {
    const ics = unfold((await feed(await issue(teacher))).body);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(ics).toContain("SUMMARY:数学の授業（山田 花子）");
    expect(ics).toContain("SUMMARY:数学の授業（生徒 二）");
    expect(ics).toContain(`UID:special-${ids.special}@learnize`);
  });

  it("欠席の連絡をした特別授業は、その生徒のカレンダーから消える", async () => {
    const ics = unfold((await feed(await issue(other))).body);
    expect(ics).toContain(`UID:lesson-${ids.otherLesson}@learnize`);
    expect(ics).not.toContain("special-");
  });

  it("発行し直すと前の URL は 404。止めると URL も 404。でたらめな URL も 404", async () => {
    const first = await issue(student);
    const second = await issue(student);
    expect(second).not.toBe(first);
    expect((await feed(first)).statusCode).toBe(404);
    expect((await feed(second)).statusCode).toBe(200);
    expect((await student("DELETE", "/api/me/calendar")).json()).toEqual({ feedPath: null });
    expect((await feed(second)).statusCode).toBe(404);
    expect((await feed("/api/calendar/abc.ics")).statusCode).toBe(404);
    expect((await feed("/api/calendar/" + "a".repeat(43))).statusCode).toBe(404);
  });

  it("ログインしていなければ発行できない", async () => {
    expect((await app.inject({ method: "POST", url: "/api/me/calendar", payload: {} })).statusCode).toBe(401);
  });
});

describe("ics の書き方", () => {
  it("記号のエスケープ", () => {
    expect(icsEscape("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
  it("75バイトで折り返し、日本語の文字の途中では切らない", () => {
    const line = "SUMMARY:" + "あ".repeat(60);
    const folded = foldLine(line);
    for (const part of folded.split("\r\n")) expect(Buffer.byteLength(part, "utf8")).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
  it("予定が無くてもカレンダーの形になる", () => {
    const ics = buildIcs({ name: "x", events: [], now: new Date("2026-12-14T00:00:00Z") });
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics.trimEnd().endsWith("END:VCALENDAR")).toBe(true);
  });
});
