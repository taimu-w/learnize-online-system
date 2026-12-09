import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, TEST_BIRTH, userClient } from "./helpers.js";
import { jstDateTime } from "../src/shared/time.js";

const { db, clock, app } = await setupTestApp();

const WEEK = "2026-12-14";
const at = (dateKey: string, time: string) => jstDateTime(dateKey, time).toISOString();
// 対象週の枠
const MON_17 = at("2026-12-14", "17:00");
const MON_1730 = at("2026-12-14", "17:30");
const TUE_18 = at("2026-12-15", "18:00");
const SAT_21 = at("2026-12-19", "21:00");

let ids: { s1: string; s2: string; t1: string; t2: string; math: string; eng: string };
type Client = Awaited<ReturnType<typeof userClient>>;
let t1: Client, t2: Client, s1: Client, s2: Client;
let admin: Awaited<ReturnType<typeof adminClient>>;

const slot = (startAt: string, extra: object = {}) => ({
  startAt,
  preference: "AVAILABLE",
  studentFilter: "ALL",
  studentIds: [],
  ...extra,
});
const teacherBody = (slots: object[], extra: object = {}) => ({
  weekStart: WEEK,
  slots,
  messages: [],
  messageToAdmin: "",
  ...extra,
});
const studentBody = (slots: string[], extra: object = {}) => ({
  weekStart: WEEK,
  isOff: false,
  messageToAdmin: "",
  slots,
  requests: { [ids.math]: 1 },
  ...extra,
});

beforeEach(async () => {
  clock.set(new Date("2026-12-08T10:00:00+09:00")); // 火曜 → 対象は 12/14 の週
  const base = await resetData(db);
  const t2u = await db.user.create({
    data: { role: "TEACHER", loginCode: "12", familyName: "鈴木", givenName: "二郎", familyNameKana: "すずき", givenNameKana: "じろう", email: "t2@example.com", birthDate: TEST_BIRTH },
  });
  const s2u = await db.user.create({
    data: {
      role: "STUDENT",
      loginCode: "202",
      familyName: "田中",
      givenName: "三子",
      familyNameKana: "たなか",
      givenNameKana: "みつこ",
      email: "s2@example.com",
      birthDate: TEST_BIRTH,
      student: { create: {} },
    },
  });
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  const eng = await db.subject.findUniqueOrThrow({ where: { name: "英語" } });
  // 生徒1: 数学=講師1、英語=講師2 / 生徒2: 数学=講師1
  await db.assignment.createMany({
    data: [
      { studentId: base.student.id, subjectId: math.id, teacherId: base.teacher.id },
      { studentId: base.student.id, subjectId: eng.id, teacherId: t2u.id },
      { studentId: s2u.id, subjectId: math.id, teacherId: base.teacher.id },
    ],
  });
  ids = { s1: base.student.id, s2: s2u.id, t1: base.teacher.id, t2: t2u.id, math: math.id, eng: eng.id };
  t1 = await userClient(app, "11");
  t2 = await userClient(app, "12");
  s1 = await userClient(app, "201");
  s2 = await userClient(app, "202");
  admin = await adminClient(app);
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("講師のシフト提出", () => {
  it("対象の週の枠（54枠）と、担当生徒だけが出る", async () => {
    const v = (await t1("GET", "/api/teacher/submission")).json();
    expect(v.weekStart).toBe(WEEK);
    expect(v.slots).toHaveLength(54);
    expect(v.students.map((s: { name: string }) => s.name).sort()).toEqual(["山田 花子", "田中 三子"].sort());
    expect(v.canEdit).toBe(true);
    expect(v.submittedAt).toBeNull();
  });

  it("曜日ごとの時間帯（土曜だけ午前も）の枠が出て、午前の枠も提出できる", async () => {
    await db.appSettings.update({
      where: { id: 1 },
      data: { weekdayTimeRanges: { "6": [{ start: "10:00", end: "12:00" }, { start: "17:00", end: "21:30" }] } },
    });
    const SAT_10 = at("2026-12-19", "10:00");
    const v = (await t1("GET", "/api/teacher/submission")).json();
    expect(v.slots).toHaveLength(54 + 4);
    expect(v.slots.some((s: { startAt: string }) => s.startAt === SAT_10)).toBe(true);
    expect((await t1("PUT", "/api/teacher/submission", teacherBody([slot(SAT_10)]))).statusCode).toBe(200);
    // 平日の午前は枠ではないので出せない
    expect((await t1("PUT", "/api/teacher/submission", teacherBody([slot(at("2026-12-18", "10:00"))]))).statusCode).not.toBe(200);
  });

  it("可能・希望・生徒指定・メッセージを保存できる", async () => {
    const res = await t1(
      "PUT",
      "/api/teacher/submission",
      teacherBody(
        [slot(MON_17), slot(MON_1730, { preference: "PREFERRED", studentFilter: "ONLY", studentIds: [ids.s1] })],
        { messages: [{ body: "土曜日だとうれしいです", studentIds: [ids.s2] }], messageToAdmin: "来週は早めに帰ります" },
      ),
    );
    expect(res.statusCode).toBe(200);
    const v = (await t1("GET", "/api/teacher/submission")).json();
    expect(v.submittedAt).not.toBeNull();
    expect(v.current.slots).toHaveLength(2);
    expect(v.current.slots.find((s: { startAt: string }) => s.startAt === MON_1730)).toMatchObject({
      preference: "PREFERRED",
      studentFilter: "ONLY",
      studentIds: [ids.s1],
    });
    expect(v.current.messages).toEqual([{ body: "土曜日だとうれしいです", studentIds: [ids.s2] }]);
    expect(v.current.messageToAdmin).toBe("来週は早めに帰ります");
  });

  it("締め切り前なら、提出済みでも何度でも直せる", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]));
    expect((await t1("PUT", "/api/teacher/submission", teacherBody([slot(TUE_18)]))).statusCode).toBe(200);
    const v = (await t1("GET", "/api/teacher/submission")).json();
    expect(v.current.slots.map((s: { startAt: string }) => s.startAt)).toEqual([TUE_18]);
  });

  it("締め切り後: 提出済みなら編集できない", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]));
    clock.set(new Date("2026-12-12T15:00:00+09:00")); // 土曜15:00
    const v = (await t1("GET", "/api/teacher/submission")).json();
    expect(v.canEdit).toBe(false);
    expect(v.lockedReason).toContain("締め切り");
    const res = await t1("PUT", "/api/teacher/submission", teacherBody([slot(TUE_18)]));
    expect(res.statusCode).toBe(409);
  });

  it("締め切り後でも、一度も提出していなければ提出できる（提出後は編集できない）", async () => {
    clock.set(new Date("2026-12-13T20:00:00+09:00")); // 日曜
    expect((await t2("GET", "/api/teacher/submission")).json().canEdit).toBe(true);
    expect((await t2("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]))).statusCode).toBe(200);
    expect((await t2("PUT", "/api/teacher/submission", teacherBody([slot(TUE_18)]))).statusCode).toBe(409);
  });

  it("おかしな内容は保存できない", async () => {
    const bad = async (body: object) => (await t1("PUT", "/api/teacher/submission", body)).statusCode;
    expect(await bad(teacherBody([slot(at("2026-12-20", "17:00"))]))).toBe(409); // 日曜（授業なし）
    expect(await bad(teacherBody([slot(at("2026-12-14", "16:30"))]))).toBe(409); // 時間外
    expect(await bad(teacherBody([slot(MON_17, { studentFilter: "ONLY", studentIds: [] })]))).toBe(409);
    expect(await bad(teacherBody([slot(MON_17), slot(MON_17)]))).toBe(409);
    // 担当していない生徒（講師2は生徒2を担当していない）
    expect((await t2("PUT", "/api/teacher/submission", teacherBody([slot(MON_17, { studentFilter: "ONLY", studentIds: [ids.s2] })]))).statusCode).toBe(409);
  });

  it("管理者が今週休みにした講師は提出できない", async () => {
    await admin("PUT", "/api/admin/week-offs", { weekStart: WEEK, userIds: [ids.t1] });
    const v = (await t1("GET", "/api/teacher/submission")).json();
    expect(v.isOffByAdmin).toBe(true);
    expect(v.canEdit).toBe(false);
    expect((await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]))).statusCode).toBe(409);
  });

  it("前の週の提出をワンタッチ用に、この週の同じ曜日・時刻で返す", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17, { preference: "PREFERRED" }), slot(SAT_21)]));
    const v = (await t1("GET", "/api/teacher/submission?week=2026-12-21")).json();
    expect(v.previousSlots.map((s: { startAt: string; preference: string }) => [s.startAt, s.preference])).toEqual([
      [at("2026-12-21", "17:00"), "PREFERRED"],
      [at("2026-12-26", "21:00"), "AVAILABLE"],
    ]);
  });

  it("選べる週は対象の週から4週先まで", async () => {
    expect((await t1("GET", "/api/teacher/submission?week=2026-12-07")).statusCode).toBe(400);
    expect((await t1("GET", "/api/teacher/submission?week=2027-01-04")).statusCode).toBe(200);
    expect((await t1("GET", "/api/teacher/submission?week=2027-01-11")).statusCode).toBe(400);
    expect((await t1("GET", "/api/teacher/submission?week=2026-12-15")).statusCode).toBe(400); // 月曜でない
  });
});

describe("生徒の予定提出", () => {
  const open = () => clock.set(new Date("2026-12-12T16:00:00+09:00")); // 土曜16:00

  it("提出期間（土曜16:00〜日曜22:00）の外は編集できない", async () => {
    let v = (await s1("GET", "/api/student/submission")).json();
    expect(v.canEdit).toBe(false);
    expect(v.lockedReason).toContain("まだ");
    expect((await s1("PUT", "/api/student/submission", studentBody([]))).statusCode).toBe(409);
    clock.set(new Date("2026-12-13T22:00:00+09:00"));
    v = (await s1("GET", "/api/student/submission")).json();
    expect(v.canEdit).toBe(false);
    expect(v.lockedReason).toContain("締め切り");
  });

  it("担当講師の空き枠を合わせて見せる。未提出の講師の枠は見せない", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17), slot(TUE_18)]));
    open();
    let v = (await s1("GET", "/api/student/submission")).json();
    expect(v.availableSlots).toEqual([MON_17, TUE_18]);
    expect(v.allSlots).toHaveLength(54);

    // 講師2が締め切り後に初めて提出 → その時点から見える
    await t2("PUT", "/api/teacher/submission", teacherBody([slot(SAT_21)]));
    v = (await s1("GET", "/api/student/submission")).json();
    expect(v.availableSlots).toEqual([MON_17, TUE_18, SAT_21]);
    // 生徒2は講師2の担当ではない
    expect((await s2("GET", "/api/student/submission")).json().availableSlots).toEqual([MON_17, TUE_18]);
  });

  it("生徒指定: この生徒のみ／この生徒以外", async () => {
    await t1(
      "PUT",
      "/api/teacher/submission",
      teacherBody([
        slot(MON_17, { studentFilter: "ONLY", studentIds: [ids.s1] }),
        slot(TUE_18, { studentFilter: "EXCEPT", studentIds: [ids.s1] }),
      ]),
    );
    open();
    expect((await s1("GET", "/api/student/submission")).json().availableSlots).toEqual([MON_17]);
    expect((await s2("GET", "/api/student/submission")).json().availableSlots).toEqual([TUE_18]);
  });

  it("講師名と「希望」は生徒に見せない", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17, { preference: "PREFERRED" })]));
    open();
    const body = (await s1("GET", "/api/student/submission")).body;
    expect(body).not.toContain("PREFERRED");
    expect(body).not.toContain("佐藤");
    expect(body).not.toContain(ids.t1);
  });

  it("管理者が今週休みにした講師の枠は見せない", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]));
    await admin("PUT", "/api/admin/week-offs", { weekStart: WEEK, userIds: [ids.t1] });
    open();
    expect((await s1("GET", "/api/student/submission")).json().availableSlots).toEqual([]);
  });

  it("管理者が今週休みにした生徒は提出できない", async () => {
    await admin("PUT", "/api/admin/week-offs", { weekStart: WEEK, userIds: [ids.s1] });
    open();
    const v = (await s1("GET", "/api/student/submission")).json();
    expect(v.isOffByAdmin).toBe(true);
    expect(v.canEdit).toBe(false);
    expect((await s1("PUT", "/api/student/submission", studentBody([]))).statusCode).toBe(409);
  });

  it("行ける枠・希望回数・メッセージを保存できる。選べない枠や回数の超過は不可", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17), slot(TUE_18)]));
    open();
    const v = (await s1("GET", "/api/student/submission")).json();
    expect(v.subjects.map((s: { name: string }) => s.name)).toEqual(["数学", "英語"]);
    expect(v.maxWeeklyPerSubject).toBe(3);
    // 希望回数の初期値は1回
    expect(v.current.requests).toEqual({ [ids.math]: 1, [ids.eng]: 1 });
    // 受講していない教科（生徒2の英語）は聞かない
    expect((await s2("GET", "/api/student/submission")).json().subjects.map((s: { name: string }) => s.name)).toEqual(["数学"]);

    const ok = await s1("PUT", "/api/student/submission", studentBody([MON_17, TUE_18], { requests: { [ids.math]: 2, [ids.eng]: 0 }, messageToAdmin: "よろしく" }));
    expect(ok.statusCode).toBe(200);
    const saved = (await s1("GET", "/api/student/submission")).json();
    expect(saved.current).toEqual({ isOff: false, messageToAdmin: "よろしく", slots: [MON_17, TUE_18], requests: { [ids.math]: 2, [ids.eng]: 0 } });
    expect(saved.submittedAt).not.toBeNull();

    expect((await s1("PUT", "/api/student/submission", studentBody([SAT_21]))).statusCode).toBe(409);
    expect((await s1("PUT", "/api/student/submission", studentBody([], { requests: { [ids.math]: 4 } }))).statusCode).toBe(409);
    expect((await s2("PUT", "/api/student/submission", studentBody([], { requests: { [ids.eng]: 1 } }))).statusCode).toBe(409); // 受講なし
  });

  it("「今週は休み」を選ぶと枠は保存しない（提出済みとして扱う）", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]));
    open();
    await s1("PUT", "/api/student/submission", studentBody([MON_17], { isOff: true }));
    const v = (await s1("GET", "/api/student/submission")).json();
    expect(v.current.isOff).toBe(true);
    expect(v.current.slots).toEqual([]);
    expect(v.submittedAt).not.toBeNull();
  });

  it("講師からのメッセージ: 対象の生徒か、指定なし（担当生徒全員）のものだけ見える", async () => {
    await t1(
      "PUT",
      "/api/teacher/submission",
      teacherBody([], {
        messages: [
          { body: "全員へ", studentIds: [] },
          { body: "生徒2へ", studentIds: [ids.s2] },
        ],
      }),
    );
    open();
    expect((await s1("GET", "/api/student/submission")).json().messages).toEqual(["全員へ"]);
    expect((await s2("GET", "/api/student/submission")).json().messages.sort()).toEqual(["全員へ", "生徒2へ"].sort());
  });

  it("前の週に選んだ枠を、この週の選べる枠に合わせて返す", async () => {
    // 前の週（12/7）の提出をDBに直接作る
    const prevWeek = await db.week.create({ data: { startDate: new Date("2026-12-07T00:00:00Z") } });
    await db.studentSubmission.create({
      data: {
        weekId: prevWeek.id,
        studentId: ids.s1,
        submittedAt: new Date(),
        slots: { create: [{ startAt: new Date(at("2026-12-07", "17:00")) }, { startAt: new Date(at("2026-12-08", "20:00")) }] },
      },
    });
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]));
    open();
    // 火曜20:00は今週選べないので除く
    expect((await s1("GET", "/api/student/submission")).json().previousSlots).toEqual([MON_17]);
  });
});

describe("管理者: 提出状況", () => {
  it("講師・生徒ごとの提出の有無とメッセージが見える", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17, { preference: "PREFERRED" }), slot(TUE_18)], { messageToAdmin: "連絡です" }));
    clock.set(new Date("2026-12-12T17:00:00+09:00"));
    await s1("PUT", "/api/student/submission", studentBody([MON_17], { messageToAdmin: "管理者へ" }));
    await admin("PUT", "/api/admin/week-offs", { weekStart: WEEK, userIds: [ids.s2] });
    const v = (await admin("GET", `/api/admin/submissions?week=${WEEK}`)).json();
    expect(v.teachers.find((t: { id: string }) => t.id === ids.t1)).toMatchObject({ slotCount: 2, preferredCount: 1, messageToAdmin: "連絡です" });
    expect(v.teachers.find((t: { id: string }) => t.id === ids.t2).submittedAt).toBeNull();
    expect(v.students.find((s: { id: string }) => s.id === ids.s1)).toMatchObject({
      slotCount: 1,
      messageToAdmin: "管理者へ",
      requests: [
        { subject: "数学", count: 1 },
        { subject: "英語", count: 1 }, // 送られなかった教科は初期値の1回
      ],
    });
    expect(v.students.find((s: { id: string }) => s.id === ids.s2)).toMatchObject({ isOffByAdmin: true, submittedAt: null });
  });

  it("講師・生徒は提出状況を見られない", async () => {
    expect((await t1("GET", "/api/admin/submissions")).statusCode).toBe(403);
    expect((await s1("GET", "/api/teacher/submission")).statusCode).toBe(403);
    expect((await t1("GET", "/api/student/submission")).statusCode).toBe(403);
  });
});

describe("提出の後で、選べる枠・担当が変わったとき", () => {
  const open = () => clock.set(new Date("2026-12-12T16:00:00+09:00")); // 土曜16:00

  it("生徒: 管理者が講師を今週休みにして選べなくなった枠は、提出の画面から外れ、出し直せる", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]));
    await t2("PUT", "/api/teacher/submission", teacherBody([slot(TUE_18)]));
    open();
    expect((await s1("PUT", "/api/student/submission", studentBody([MON_17, TUE_18]))).statusCode).toBe(200);
    // 講師2が急に休みになった
    expect((await admin("PUT", "/api/admin/week-offs", { weekStart: WEEK, userIds: [ids.t2] })).statusCode).toBe(200);
    const v = (await s1("GET", "/api/student/submission")).json();
    expect(v.current.slots).toEqual([MON_17]);
    const again = await s1("PUT", "/api/student/submission", studentBody(v.current.slots, { requests: v.current.requests }));
    expect(again.statusCode).toBe(200);
  });

  it("生徒: 希望回数の上限が下がったら、保存した回数は上限に合わせて出す", async () => {
    await t1("PUT", "/api/teacher/submission", teacherBody([slot(MON_17)]));
    open();
    await s1("PUT", "/api/student/submission", studentBody([MON_17], { requests: { [ids.math]: 3, [ids.eng]: 1 } }));
    await db.appSettings.update({ where: { id: 1 }, data: { maxWeeklyPerSubject: 2 } });
    const v = (await s1("GET", "/api/student/submission")).json();
    expect(v.current.requests).toEqual({ [ids.math]: 2, [ids.eng]: 1 });
    expect((await s1("PUT", "/api/student/submission", studentBody(v.current.slots, { requests: v.current.requests }))).statusCode).toBe(200);
  });

  it("講師: 担当から外れた生徒は、生徒指定とメッセージから外れ、出し直せる（その生徒だけあてのメッセージは消える）", async () => {
    await t1(
      "PUT",
      "/api/teacher/submission",
      teacherBody([slot(MON_17, { studentFilter: "ONLY", studentIds: [ids.s1, ids.s2] }), slot(TUE_18, { studentFilter: "EXCEPT", studentIds: [ids.s2] })], {
        messages: [
          { body: "二人へ", studentIds: [ids.s1, ids.s2] },
          { body: "生徒2だけへ", studentIds: [ids.s2] },
        ],
      }),
    );
    // 生徒2の数学の担当を外す
    await db.assignment.deleteMany({ where: { studentId: ids.s2, teacherId: ids.t1 } });
    const v = (await t1("GET", "/api/teacher/submission")).json();
    const byStart = Object.fromEntries(v.current.slots.map((s: { startAt: string }) => [s.startAt, s]));
    expect(byStart[MON_17]).toMatchObject({ studentFilter: "ONLY", studentIds: [ids.s1] });
    // 「生徒2以外」は、生徒2が外れたら「全員OK」と同じ
    expect(byStart[TUE_18]).toMatchObject({ studentFilter: "ALL", studentIds: [] });
    expect(v.current.messages).toEqual([{ body: "二人へ", studentIds: [ids.s1] }]);
    const again = await t1("PUT", "/api/teacher/submission", teacherBody(v.current.slots, { messages: v.current.messages }));
    expect(again.statusCode).toBe(200);
  });
});
