import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp } from "./helpers.js";
import { jstDateTime } from "../src/shared/time.js";
import { getOrCreateWeek } from "../src/server/admin/weeks.js";
import type { LessonCheck, ScheduleBoard } from "../src/shared/schedule-types.js";

const { db, clock, app } = await setupTestApp();
const WEEK = "2026-12-14";
const at = (d: string, t: string) => jstDateTime(d, t).toISOString();
const MON17 = at("2026-12-14", "17:00");
const MON1730 = at("2026-12-14", "17:30");
const TUE17 = at("2026-12-15", "17:00");

let admin: Awaited<ReturnType<typeof adminClient>>;
let ids: Record<string, string>;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

beforeEach(async () => {
  clock.set(new Date("2026-12-14T08:00:00+09:00"));
  const base = await resetData(db);
  const s2 = await db.user.create({
    data: { role: "STUDENT", loginCode: "02", familyName: "生徒", givenName: "二", familyNameKana: "せいと", givenNameKana: "に", email: "s2@example.com", student: { create: {} } },
  });
  const t2 = await db.user.create({
    data: { role: "TEACHER", loginCode: "102", familyName: "講師", givenName: "二", familyNameKana: "こうし", givenNameKana: "に", email: "t2@example.com" },
  });
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  const eng = await db.subject.findUniqueOrThrow({ where: { name: "英語" } });
  const other = await db.subject.create({ data: { name: "国語", autoSchedule: false, sortOrder: 9 } });
  ids = { s1: base.student.id, s2: s2.id, t1: base.teacher.id, t2: t2.id, math: math.id, eng: eng.id, other: other.id };
  await db.assignment.createMany({
    data: [
      { studentId: ids.s1, subjectId: math.id, teacherId: ids.t1 },
      { studentId: ids.s1, subjectId: eng.id, teacherId: ids.t2 },
      { studentId: ids.s2, subjectId: math.id, teacherId: ids.t1 },
      { studentId: ids.s1, subjectId: other.id, teacherId: ids.t2 },
    ],
  });
  const week = await getOrCreateWeek(db, WEEK);
  for (const [t, slots] of [
    [ids.t1, [MON17, MON1730, TUE17]],
    [ids.t2, [MON17]],
  ] as const) {
    await db.teacherSubmission.create({
      data: { weekId: week.id, teacherId: t, submittedAt: new Date(), slots: { create: slots.map((s) => ({ startAt: new Date(s), preference: "AVAILABLE" as const })) } },
    });
  }
  await db.studentSubmission.create({
    data: {
      weekId: week.id,
      studentId: ids.s1,
      submittedAt: new Date(),
      messageToAdmin: "月曜は早めに帰ります",
      slots: { create: [MON17, MON1730, TUE17].map((s) => ({ startAt: new Date(s) })) },
      requests: { create: [{ subjectId: math.id, count: 1 }, { subjectId: eng.id, count: 1 }] },
    },
  });
  await db.studentSubmission.create({
    data: { weekId: week.id, studentId: ids.s2, submittedAt: new Date(), slots: { create: [{ startAt: new Date(MON1730) }] }, requests: { create: [{ subjectId: math.id, count: 2 }] } },
  });
  admin = await adminClient(app);
});

const board = async () => (await admin("GET", `/api/admin/schedule?week=${WEEK}`)).json() as ScheduleBoard;
const draft = (o: Partial<Record<"startAt" | "studentId" | "subjectId" | "teacherId", string>>) => ({
  weekStart: WEEK,
  startAt: MON17,
  studentId: ids.s1,
  subjectId: ids.math,
  teacherId: ids.t1,
  ...o,
});

describe("管理者の日程調整", () => {
  it("自動調整を実行すると「仮」の授業ができ、取れなかった生徒が出る", async () => {
    const run = await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK });
    expect(run.statusCode).toBe(200);
    const b = await board();
    expect(b.status).toBe("AUTO_SCHEDULED");
    expect(b.lessons.every((l) => l.status === "TENTATIVE" && l.kind === "REFLECTION")).toBe(true);
    // 生徒1の英語は講師2の月17:00しかない → 生徒1の数学は火17:00、生徒2の数学は月17:30
    const key = (l: ScheduleBoard["lessons"][number]) => `${l.studentId}|${l.subjectId}|${l.teacherId}|${l.startAt}`;
    expect(b.lessons.map(key).sort()).toEqual(
      [`${ids.s2}|${ids.math}|${ids.t1}|${MON1730}`, `${ids.s1}|${ids.math}|${ids.t1}|${TUE17}`, `${ids.s1}|${ids.eng}|${ids.t2}|${MON17}`].sort(),
    );
    expect(b.unmet).toEqual([]);
    expect(b.shortfall).toEqual([{ studentId: ids.s2, subjectId: ids.math, requested: 2, assigned: 1 }]);
    expect(b.students.find((s) => s.id === ids.s1)!.messageToAdmin).toBe("月曜は早めに帰ります");
  });

  it("手で追加: 重なりなどは保存を止め、提出外などは警告だけ", async () => {
    await admin("POST", "/api/admin/lessons", draft({}));
    // 生徒の重複
    const dup = await admin("POST", "/api/admin/lessons", draft({ subjectId: ids.eng, teacherId: ids.t2 }));
    expect(dup.statusCode).toBe(409);
    expect((dup.json().check as LessonCheck).errors).toContain("生徒がこの時間に別の授業を受けています");
    // 講師の重複 + 同じ日に同じ教科
    const c = (await admin("POST", "/api/admin/lessons/check", draft({ startAt: MON1730 }))).json() as LessonCheck;
    expect(c.errors).toContain("この生徒は同じ日に数学の授業があります");
    const c2 = (await admin("POST", "/api/admin/lessons/check", draft({ studentId: ids.s2 }))).json() as LessonCheck;
    expect(c2.errors).toContain("講師がこの時間に別の授業をしています");
    // 担当でない講師
    const c3 = (await admin("POST", "/api/admin/lessons/check", draft({ startAt: TUE17, teacherId: ids.t2 }))).json() as LessonCheck;
    expect(c3.errors).toContain("この講師はこの生徒の数学の担当ではありません");
    // 提出外・行けない時間は警告だけで保存できる
    const ok = await admin("POST", "/api/admin/lessons", draft({ startAt: TUE17, studentId: ids.s2 }));
    expect(ok.statusCode).toBe(200);
    expect(ok.json().warnings).toEqual(["生徒が行ける時間に入っていません"]);
    // 手動の教科は「手動追加」。提出外の講師は警告
    const manual = await admin("POST", "/api/admin/lessons", draft({ startAt: TUE17, subjectId: ids.other, teacherId: ids.t2 }));
    expect(manual.statusCode).toBe(200);
    expect(manual.json().warnings).toContain("講師が提出していない時間です");
    const b = await board();
    expect(b.lessons.find((l) => l.subjectId === ids.other)!.kind).toBe("MANUAL");
  });

  it("部屋数・週の上限を超えると保存できない。希望回数を超えるのは警告", async () => {
    await db.appSettings.update({ where: { id: 1 }, data: { maxParallelLessons: 1, maxWeeklyPerSubject: 1 } });
    await admin("POST", "/api/admin/lessons", draft({}));
    const room = (await admin("POST", "/api/admin/lessons/check", draft({ studentId: ids.s2, subjectId: ids.math, teacherId: ids.t1 }))).json();
    expect(room.errors).toContain("この時間はすでに1部屋使っています");
    const limit = (await admin("POST", "/api/admin/lessons/check", draft({ startAt: TUE17 }))).json();
    expect(limit.errors).toContain("数学は週1回までです");
    expect(limit.warnings).toContain("生徒の希望回数（1回）より多くなります");
  });

  it("修正（時間・講師の変更）にも同じ確認をする", async () => {
    const a = (await admin("POST", "/api/admin/lessons", draft({}))).json();
    const b2 = (await admin("POST", "/api/admin/lessons", draft({ startAt: MON1730, studentId: ids.s2 }))).json();
    const clash = await admin("PATCH", `/api/admin/lessons/${b2.id}`, draft({ studentId: ids.s2 }));
    expect(clash.statusCode).toBe(409);
    const move = await admin("PATCH", `/api/admin/lessons/${a.id}`, draft({ startAt: TUE17 }));
    expect(move.statusCode).toBe(200);
    expect(move.json().warnings).toEqual([]);
    // 自分自身とは重ならない
    expect((await admin("PATCH", `/api/admin/lessons/${a.id}`, draft({ startAt: TUE17 }))).statusCode).toBe(200);
  });

  it("確定すると全部「確定」になり、自動調整はやり直せない。確定後の削除は「取消」", async () => {
    await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK });
    const conf = await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK });
    expect(conf.json().confirmed).toBe(3);
    let b = await board();
    expect(b.status).toBe("CONFIRMED");
    expect(b.lessons.every((l) => l.status === "CONFIRMED")).toBe(true);
    expect((await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK })).statusCode).toBe(409);
    expect((await admin("POST", "/api/admin/schedule/confirm", { weekStart: WEEK })).statusCode).toBe(409);
    const target = b.lessons[0]!;
    await admin("DELETE", `/api/admin/lessons/${target.id}`);
    b = await board();
    expect(b.lessons.find((l) => l.id === target.id)!.status).toBe("CANCELLED");
    // 取消の枠には新しく入れられる。確定後に追加した授業は「確定」
    const add = await admin("POST", "/api/admin/lessons", {
      weekStart: WEEK,
      startAt: target.startAt,
      studentId: target.studentId,
      subjectId: target.subjectId,
      teacherId: target.teacherId,
    });
    expect(add.statusCode).toBe(200);
    b = await board();
    expect(b.lessons.find((l) => l.id === add.json().id)!.status).toBe("CONFIRMED");
  });

  it("自動調整のやり直しでは、手動追加の授業は残し、重ならないように組む", async () => {
    await admin("POST", "/api/admin/lessons", draft({ startAt: MON1730, subjectId: ids.other, teacherId: ids.t2 }));
    await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK });
    await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK });
    const b = await board();
    expect(b.lessons.filter((l) => l.kind === "MANUAL")).toHaveLength(1);
    const s1At1730 = b.lessons.filter((l) => l.studentId === ids.s1 && l.startAt === MON1730);
    expect(s1At1730).toHaveLength(1);
  });

  it("講師・生徒は使えない", async () => {
    const res = await app.inject({ method: "GET", url: `/api/admin/schedule?week=${WEEK}` });
    expect(res.statusCode).toBe(401);
  });
});

describe("授業の時間帯を枠にとらわれず決める", () => {
  const check = async (o: Record<string, string>) => (await admin("POST", "/api/admin/lessons/check", { ...draft({}), ...o })).json() as LessonCheck;

  it("枠とずれた時間帯でも保存でき、終わりの時刻が残る（枠と違うことは警告）", async () => {
    const res = await admin("POST", "/api/admin/lessons", { ...draft({}), startAt: at("2026-12-14", "17:10"), endAt: at("2026-12-14", "17:50") });
    expect(res.statusCode).toBe(200);
    // 講師・生徒は 17:00 と 17:30 の枠を出している → つないだ範囲に入るので提出外の警告は出ない
    expect(res.json().warnings).toEqual(["決まった枠（30分）と違う時間帯です"]);
    const l = (await board()).lessons.find((x) => x.id === res.json().id)!;
    expect(l.startAt).toBe(at("2026-12-14", "17:10"));
    expect(l.endAt).toBe(at("2026-12-14", "17:50"));
  });

  it("終わりを省くと1枠分", async () => {
    const res = await admin("POST", "/api/admin/lessons", draft({}));
    const l = (await board()).lessons.find((x) => x.id === res.json().id)!;
    expect(l.endAt).toBe(MON1730);
    expect(res.json().warnings).toEqual([]);
  });

  it("重なりは時間帯で調べる（端が接するだけなら重ならない）", async () => {
    await admin("POST", "/api/admin/lessons", { ...draft({}), startAt: at("2026-12-14", "17:10"), endAt: at("2026-12-14", "17:50") });
    const clash = await check({ studentId: ids.s2, startAt: MON1730, endAt: at("2026-12-14", "18:00") });
    expect(clash.errors).toContain("講師がこの時間に別の授業をしています");
    const touch = await check({ studentId: ids.s2, startAt: at("2026-12-14", "17:50"), endAt: at("2026-12-14", "18:20") });
    expect(touch.errors).toEqual([]);
    // 部屋数も時間帯の重なりで数える
    await db.appSettings.update({ where: { id: 1 }, data: { maxParallelLessons: 1 } });
    const room = await check({ studentId: ids.s2, teacherId: ids.t1, startAt: at("2026-12-14", "17:45"), endAt: at("2026-12-14", "18:15") });
    expect(room.errors).toContain("この時間はすでに1部屋使っています");
  });

  it("終わりが始まりより前・日をまたぐ・別の週は保存できない。設定の時間帯の外は警告だけ", async () => {
    expect((await check({ endAt: at("2026-12-14", "16:30") })).errors).toEqual(["終わりの時刻は、始まりの時刻より後にしてください"]);
    expect((await check({ startAt: at("2026-12-14", "23:30"), endAt: at("2026-12-15", "00:30") })).errors).toEqual(["日をまたぐ授業は入れられません"]);
    expect((await check({ startAt: at("2026-12-21", "17:00"), endAt: at("2026-12-21", "17:30") })).errors).toEqual(["この週の日付ではありません"]);
    const late = await check({ startAt: at("2026-12-14", "22:00"), endAt: at("2026-12-14", "23:00") });
    expect(late.errors).toEqual([]);
    expect(late.warnings).toEqual(expect.arrayContaining(["決まった枠（30分）と違う時間帯です", "講師が提出していない時間です", "生徒が行ける時間に入っていません"]));
  });

  it("終わりの時刻だけ変えられる", async () => {
    const a = (await admin("POST", "/api/admin/lessons", draft({}))).json();
    const res = await admin("PATCH", `/api/admin/lessons/${a.id}`, { ...draft({}), endAt: at("2026-12-14", "18:00") });
    expect(res.statusCode).toBe(200);
    expect((await board()).lessons.find((x) => x.id === a.id)!.endAt).toBe(at("2026-12-14", "18:00"));
  });

  it("自動調整は、枠とずれた授業が重なる枠をすべてふさぐ", async () => {
    // 生徒1・講師2の手動の授業を 17:20〜17:40（17:00 と 17:30 の両方の枠にかかる）
    const m = await admin("POST", "/api/admin/lessons", { ...draft({ subjectId: ids.other, teacherId: ids.t2 }), startAt: at("2026-12-14", "17:20"), endAt: at("2026-12-14", "17:40") });
    expect(m.statusCode).toBe(200);
    await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK });
    const b = await board();
    const manual = b.lessons.find((l) => l.kind === "MANUAL")!;
    const clash = b.lessons.filter(
      (l) => l.id !== manual.id && (l.studentId === ids.s1 || l.teacherId === ids.t2) && l.startAt < manual.endAt && manual.startAt < l.endAt,
    );
    expect(clash).toEqual([]);
    // 生徒1の数学は火17:00に入る
    expect(b.lessons.some((l) => l.studentId === ids.s1 && l.subjectId === ids.math && l.startAt === TUE17)).toBe(true);
  });
});

describe("特別授業との重なり（Q47 案B）", () => {
  const special = (o: { teacherId: string; studentIds: string[]; cancelled?: boolean; absent?: string[] }) =>
    db.specialLesson.create({
      data: {
        title: "冬期講習",
        startAt: new Date(MON17),
        endAt: new Date(MON1730),
        teacherId: o.teacherId,
        cancelledAt: o.cancelled ? new Date() : null,
        students: { create: o.studentIds.map((studentId) => ({ studentId, absenceReportedAt: o.absent?.includes(studentId) ? new Date() : null })) },
      },
    });
  const lessonsOf = async () => (await board()).lessons.map((l) => `${l.studentId}|${l.subjectId}|${l.startAt}`);

  it("自動調整は、特別授業の講師・生徒をその時間の枠に入れない", async () => {
    // 講師2の月17:00は特別授業 → 生徒1の英語（講師2の月17:00だけ）は取れない
    await special({ teacherId: ids.t2, studentIds: [ids.s2] });
    expect((await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK })).statusCode).toBe(200);
    const b = await board();
    expect(b.lessons.some((l) => l.teacherId === ids.t2)).toBe(false);
    expect(b.unmet).toContainEqual({ studentId: ids.s1, subjectId: ids.eng });
  });

  it("生徒の特別授業の時間にも入れない。取り消した特別授業・欠席の連絡をした生徒はふさがない", async () => {
    await special({ teacherId: ids.t1, studentIds: [ids.s1] });
    await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK });
    expect((await lessonsOf()).some((k) => k.startsWith(ids.s1) && k.endsWith(MON17))).toBe(false);

    await db.specialLesson.deleteMany();
    await special({ teacherId: ids.t1, studentIds: [ids.s1], cancelled: true });
    await special({ teacherId: ids.t1, studentIds: [ids.s1], absent: [ids.s1] });
    await admin("POST", "/api/admin/schedule/run", { weekStart: WEEK });
    // 講師1は欠席の連絡がある特別授業でも講師なのでふさがるが、生徒1はふさがらない（講師2の英語が月17:00に入る）
    expect(await lessonsOf()).toContain(`${ids.s1}|${ids.eng}|${MON17}`);
  });

  it("手で入れるときは、重なっていても保存でき、警告が出る", async () => {
    await special({ teacherId: ids.t1, studentIds: [ids.s1] });
    const r = await admin("POST", "/api/admin/lessons", draft({}));
    expect(r.statusCode).toBe(200);
    expect(r.json().warnings).toEqual(expect.arrayContaining(["講師はこの時間に特別授業「冬期講習」があります", "生徒はこの時間に特別授業「冬期講習」があります"]));
    // 重ならない時間なら出ない
    const ok = (await admin("POST", "/api/admin/lessons/check", draft({ startAt: TUE17 }))).json() as LessonCheck;
    expect(ok.warnings.some((w) => w.includes("特別授業"))).toBe(false);
  });
});
