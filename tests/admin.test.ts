import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, userClient } from "./helpers.js";

const { db, app } = await setupTestApp();
let ids: Awaited<ReturnType<typeof resetData>>;
let req: Awaited<ReturnType<typeof adminClient>>;

beforeEach(async () => {
  ids = await resetData(db);
  req = await adminClient(app);
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const STUDENT_CSV = `ID,姓,名,みょうじ,なまえ,メール,文理,学校,学年,生年月日
201,山田,花子,やまだ,はなこ,new01@example.com,文系,A高校,高校2年,
202,鈴木,次郎,すずき,じろう,s02@example.com,理系,B高校,高校1年,2009/5/3
`;

describe("CSV取り込み（生徒）", () => {
  it("確認だけ（commit=false）では登録しない。追加・上書きの区別を返す", async () => {
    const res = await req("POST", "/api/admin/import/students", { csv: STUDENT_CSV, commit: false });
    const body = res.json();
    expect(body.errorCount).toBe(0);
    expect(body.applied).toBe(false);
    expect(body.rows.map((r: { action: string }) => r.action)).toEqual(["update", "create"]);
    expect(await db.user.count({ where: { role: "STUDENT" } })).toBe(1);
  });

  it("取り込むと、新しいIDは追加、既にあるIDは上書き（ログインの状態は変えず、空の生年月日は今の値を残す）", async () => {
    await db.user.update({ where: { id: ids.student.id }, data: { passwordHash: "x", registeredAt: new Date() } });
    const res = await req("POST", "/api/admin/import/students", { csv: STUDENT_CSV, commit: true });
    expect(res.json()).toMatchObject({ applied: true, created: 1, updated: 1 });
    const s1 = await db.user.findUniqueOrThrow({ where: { loginCode: "201" }, include: { student: true } });
    expect(s1.email).toBe("new01@example.com");
    expect(s1.student).toMatchObject({ track: "文系", school: "A高校", grade: "高校2年" });
    expect(s1.registeredAt).not.toBeNull();
    expect(s1.passwordHash).toBe("x");
    const s2 = await db.user.findUniqueOrThrow({ where: { loginCode: "202" }, include: { student: true } });
    expect(s2).toMatchObject({ role: "STUDENT", familyName: "鈴木", givenNameKana: "じろう", registeredAt: null });
    expect(s1.birthDate?.toISOString().slice(0, 10)).toBe("2010-04-15");
    expect(s2.birthDate?.toISOString().slice(0, 10)).toBe("2009-05-03");
  });

  it("生年月日は空でもよい（本人が初回登録で入れる）。読めない生年月日はエラー", async () => {
    const res = await req("POST", "/api/admin/import/students", {
      csv: `${STUDENT_CSV}203,佐々木,三郎,ささき,さぶろう,s03@example.com,,,,2009/2/30\n`,
      commit: false,
    });
    const rows = res.json().rows as { input: { loginCode: string; birthDate: string }; errors: string[]; warnings: string[] }[];
    expect(rows[0]!.errors).toEqual([]);
    expect(rows[0]!.warnings).toEqual([]);
    expect(rows[1]!.input.birthDate).toBe("2009-05-03");
    expect(rows[2]!.errors.join()).toContain("生年月日");
    expect(res.json().errorCount).toBe(1);
  });

  it("講師のCSVは最後の列（G）が生年月日", async () => {
    const res = await req("POST", "/api/admin/import/teachers", {
      csv: "ID,メール,姓,名,みょうじ,なまえ,生年月日\n15,t15@example.com,高橋,五郎,たかはし,ごろう,19900102\n",
      commit: true,
    });
    expect(res.json().applied).toBe(true);
    const t = await db.user.findUniqueOrThrow({ where: { loginCode: "15" } });
    expect(t.birthDate?.toISOString().slice(0, 10)).toBe("1990-01-02");
  });

  it("BOM付きUTF-8も読める", async () => {
    const res = await req("POST", "/api/admin/import/students", { csv: "﻿" + STUDENT_CSV, commit: true });
    expect(res.json().applied).toBe(true);
  });

  it("エラーが1行でもあれば、全体を取り込まない", async () => {
    const csv = `${STUDENT_CSV}3,佐藤,三郎,さとう,さぶろう,bad-email,,,\n202,重複,太郎,じゅうふく,たろう,d@example.com,,,\n`;
    const res = await req("POST", "/api/admin/import/students", { csv, commit: true });
    const body = res.json();
    expect(body.applied).toBe(false);
    expect(body.errorCount).toBe(2);
    const bad = body.rows.find((r: { line: number }) => r.line === 4);
    expect(bad.errors.join()).toContain("3桁");
    expect(bad.errors.join()).toContain("メールアドレス");
    expect(body.rows.find((r: { line: number }) => r.line === 5).errors.join()).toContain("3 行目と重なっています");
    expect(await db.user.count({ where: { role: "STUDENT" } })).toBe(1);
  });

  it("メールが空の行は取り込めない", async () => {
    const res = await req("POST", "/api/admin/import/students", {
      csv: "見出し\n203,田中,四郎,たなか,しろう,,,,\n",
      commit: true,
    });
    const body = res.json();
    expect(body.applied).toBe(false);
    expect(body.rows[0].errors.join()).toContain("メールアドレスが空");
  });

  it("データの行がなければエラー", async () => {
    const res = await req("POST", "/api/admin/import/students", { csv: "ID,姓\n", commit: true });
    expect(res.json().errorCount).toBe(1);
  });
});

describe("CSV取り込み（講師）", () => {
  it("講師の列の順（ID, メール, 姓, 名, みょうじ, なまえ）で読む", async () => {
    const csv = "ID,メール,姓,名,みょうじ,なまえ\n12,t12@example.com,高橋,五郎,たかはし,ごろう\n";
    const res = await req("POST", "/api/admin/import/teachers", { csv, commit: true });
    expect(res.json().applied).toBe(true);
    const t = await db.user.findUniqueOrThrow({ where: { loginCode: "12" } });
    expect(t).toMatchObject({ role: "TEACHER", email: "t12@example.com", familyName: "高橋", givenNameKana: "ごろう" });
  });

  it("3桁のIDは講師として取り込めない", async () => {
    const res = await req("POST", "/api/admin/import/teachers", { csv: "h\n201,a@b.cd,a,b,c,d\n", commit: true });
    expect(res.json().errorCount).toBe(1);
  });
});

describe("生徒・講師の登録・編集・削除", () => {
  const base = { familyName: "伊藤", givenName: "六子", familyNameKana: "いとう", givenNameKana: "むつこ", email: "ito@example.com", birthDate: "2009-07-07" };

  it("手動で登録できる（名前・ふりがな・IDだけ）。使われているIDは登録できない", async () => {
    // 生年月日・メールアドレス・学年などを送っても、追加では使わない（本人が初回ログインで登録する）
    expect((await req("POST", "/api/admin/users", { role: "STUDENT", loginCode: "205", grade: "高校3年", ...base })).statusCode).toBe(201);
    const dup = await req("POST", "/api/admin/users", { role: "STUDENT", loginCode: "205", ...base });
    expect(dup.statusCode).toBe(400);
    expect(dup.json().message).toContain("すでに使われています");
    const list = (await req("GET", "/api/admin/users")).json();
    expect(list.find((u: { loginCode: string }) => u.loginCode === "205")).toMatchObject({
      familyName: "伊藤",
      givenNameKana: "むつこ",
      grade: "",
      email: "",
      birthDate: null,
      registered: false,
    });
  });

  it("手動の追加は、ふりがなが空だと登録できない", async () => {
    const res = await req("POST", "/api/admin/users", { role: "STUDENT", loginCode: "208", ...base, givenNameKana: "" });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("ふりがな");
  });

  it("画面から登録するとき、生年月日は空でもよい（本人が初回登録で入れる）", async () => {
    const res = await req("POST", "/api/admin/users", { role: "STUDENT", loginCode: "207", ...base, birthDate: "" });
    expect(res.statusCode).toBe(201);
    const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "207", birthDate: "20090707" } });
    expect(login.json().error).toBe("NEEDS_REGISTRATION");
    const reg = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { code: "207", familyNameKana: "いとう", givenNameKana: "むつこ", birthDate: "20090707" },
    });
    expect(reg.statusCode).toBe(200);
  });

  it("編集してもIDとログインの状態は変わらない。生年月日を直せる", async () => {
    const res = await req("PATCH", `/api/admin/users/${ids.student.id}`, { ...base, grade: "既卒生", loginCode: "299" });
    expect(res.statusCode).toBe(200);
    const s = await db.user.findUniqueOrThrow({ where: { id: ids.student.id }, include: { student: true } });
    expect(s.loginCode).toBe("201");
    expect(s.familyName).toBe("伊藤");
    expect(s.student?.grade).toBe("既卒生");
    expect(s.birthDate?.toISOString().slice(0, 10)).toBe("2009-07-07");
  });

  it("生徒を削除すると、担当・提出・授業・今週休みの記録も消える", async () => {
    const subject = await db.subject.findFirstOrThrow();
    const week = await db.week.create({ data: { startDate: new Date("2026-12-14T00:00:00Z") } });
    await db.assignment.create({ data: { studentId: ids.student.id, subjectId: subject.id, teacherId: ids.teacher.id } });
    await db.studentSubmission.create({
      data: { weekId: week.id, studentId: ids.student.id, slots: { create: [{ startAt: new Date() }] } },
    });
    await db.lesson.create({
      data: {
        weekId: week.id,
        startAt: new Date(),
        endAt: new Date(),
        studentId: ids.student.id,
        subjectId: subject.id,
        teacherId: ids.teacher.id,
      },
    });
    await db.weekOff.create({ data: { weekId: week.id, userId: ids.student.id } });

    expect((await req("DELETE", `/api/admin/users/${ids.student.id}`)).statusCode).toBe(200);
    expect(await db.user.findUnique({ where: { id: ids.student.id } })).toBeNull();
    expect(await db.assignment.count()).toBe(0);
    expect(await db.studentSubmission.count()).toBe(0);
    expect(await db.studentSlot.count()).toBe(0);
    expect(await db.lesson.count()).toBe(0);
    expect(await db.weekOff.count()).toBe(0);
  });

  it("旧システムにいない新しい生徒も、画面から個別に登録して、初回登録のあとログインできる", async () => {
    expect((await req("POST", "/api/admin/users", { role: "STUDENT", loginCode: "242", ...base })).statusCode).toBe(201);
    const first = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "242", birthDate: "20090707" } });
    expect(first.json().error).toBe("NEEDS_REGISTRATION");
    const reg = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { code: "242", familyNameKana: "いとう", givenNameKana: "むつこ", birthDate: "20090707" },
    });
    expect(reg.statusCode).toBe(200);
    const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "242", birthDate: "20090707" } });
    expect(login.statusCode).toBe(200);
  });

  it("編集では、メールアドレスが空でも保存できる（本人が次のログインで登録する）", async () => {
    const res = await req("PATCH", `/api/admin/users/${ids.student.id}`, { ...base, email: "" });
    expect(res.statusCode).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.student.id } })).email).toBeNull();
  });

  it("CSV取り込みはシステム管理者だけ。管理者権限を持つ講師は 403（手動の追加はできる）", async () => {
    await db.user.update({ where: { id: ids.teacher.id }, data: { isAdmin: true } });
    const t = await userClient(app, "11");
    expect((await t("POST", "/api/admin/import/students", { csv: STUDENT_CSV, commit: false })).statusCode).toBe(403);
    expect((await t("POST", "/api/admin/users", { role: "STUDENT", loginCode: "243", ...base })).statusCode).toBe(201);
  });

  it("講師を削除すると、担当・授業の記録も消える", async () => {
    const subject = await db.subject.findFirstOrThrow();
    await db.assignment.create({ data: { studentId: ids.student.id, subjectId: subject.id, teacherId: ids.teacher.id } });
    await db.lesson.create({
      data: { startAt: new Date(), endAt: new Date(), studentId: ids.student.id, subjectId: subject.id, teacherId: ids.teacher.id },
    });
    expect((await req("DELETE", `/api/admin/users/${ids.teacher.id}`)).statusCode).toBe(200);
    expect(await db.user.findUnique({ where: { id: ids.teacher.id } })).toBeNull();
    expect(await db.assignment.count()).toBe(0);
    expect(await db.lesson.count()).toBe(0);
    expect(await db.user.findUnique({ where: { id: ids.student.id } })).not.toBeNull();
  });

  it("管理者は削除できない", async () => {
    const admin = await db.user.findFirstOrThrow({ where: { role: "ADMIN" } });
    expect((await req("DELETE", `/api/admin/users/${admin.id}`)).statusCode).toBe(404);
  });
});

describe("教科と担当", () => {
  it("初期の教科は数学・英語（自動調整の対象）", async () => {
    const subjects = (await req("GET", "/api/admin/subjects")).json();
    expect(subjects.map((s: { name: string; autoSchedule: boolean }) => [s.name, s.autoSchedule])).toEqual([
      ["数学", true],
      ["英語", true],
    ]);
  });

  it("自動調整しない教科を追加できる。同じ名前は不可", async () => {
    expect((await req("POST", "/api/admin/subjects", { name: "国語", autoSchedule: false })).statusCode).toBe(201);
    expect((await req("POST", "/api/admin/subjects", { name: "国語", autoSchedule: false })).statusCode).toBe(400);
  });

  it("生徒・教科ごとに担当講師を複数設定でき、空にすると受講なし", async () => {
    const t2 = await db.user.create({ data: { role: "TEACHER", loginCode: "12", familyName: "講師", givenName: "2" } });
    const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
    const url = `/api/admin/assignments/${ids.student.id}/${math.id}`;
    expect((await req("PUT", url, { teacherIds: [ids.teacher.id, t2.id] })).statusCode).toBe(200);
    let dto = (await req("GET", "/api/admin/assignments")).json();
    expect(dto.assignments[ids.student.id][math.id].sort()).toEqual([ids.teacher.id, t2.id].sort());

    await req("PUT", url, { teacherIds: [] });
    dto = (await req("GET", "/api/admin/assignments")).json();
    expect(dto.assignments[ids.student.id]).toBeUndefined();
  });

  it("教科を削除すると、その教科の担当・授業の記録も消える", async () => {
    const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
    await db.assignment.create({ data: { studentId: ids.student.id, subjectId: math.id, teacherId: ids.teacher.id } });
    await db.lesson.create({
      data: { startAt: new Date(), endAt: new Date(), studentId: ids.student.id, subjectId: math.id, teacherId: ids.teacher.id },
    });
    expect((await req("DELETE", `/api/admin/subjects/${math.id}`)).statusCode).toBe(200);
    expect(await db.subject.count()).toBe(1);
    expect(await db.assignment.count()).toBe(0);
    expect(await db.lesson.count()).toBe(0);
    expect((await req("DELETE", `/api/admin/subjects/${math.id}`)).statusCode).toBe(404);
  });

  it("講師でない人は担当にできない", async () => {
    const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
    const res = await req("PUT", `/api/admin/assignments/${ids.student.id}/${math.id}`, { teacherIds: [ids.student.id] });
    expect(res.statusCode).toBe(400);
  });
});

describe("設定", () => {
  it("初期値は仕様どおり", async () => {
    const s = (await req("GET", "/api/admin/settings")).json();
    expect(s).toMatchObject({
      lessonWeekdays: [1, 2, 3, 4, 5, 6],
      dayStartTime: "17:00",
      dayEndTime: "21:30",
      slotMinutes: 30,
      teacherDeadlineDayOffset: -2,
      teacherDeadlineTime: "15:00",
      studentOpenDayOffset: -2,
      studentOpenTime: "16:00",
      studentDeadlineDayOffset: -1,
      studentDeadlineTime: "22:00",
      teacherReminderTime: "10:00",
      studentReminderTime: "15:00",
      noSubmissionNoticeDayOffset: 0,
      noSubmissionNoticeTime: "07:00",
      maxParallelLessons: 2,
      maxWeeklyPerSubject: 3,
      morningReminderTime: "08:00",
      lessonReminderMinutesBefore: 30,
      headAdminId: null,
    });
  });

  it("塾長（管理者のトップ）は管理者権限のある講師だけ選べる（未設定も可）", async () => {
    const s = (await req("GET", "/api/admin/settings")).json();
    // 管理者でない講師・生徒は選べない
    expect((await req("PUT", "/api/admin/settings", { ...s, headAdminId: ids.teacher.id })).statusCode).toBe(400);
    expect((await req("PUT", "/api/admin/settings", { ...s, headAdminId: ids.student.id })).statusCode).toBe(400);
    await db.user.update({ where: { id: ids.teacher.id }, data: { isAdmin: true } });
    const ok = await req("PUT", "/api/admin/settings", { ...s, headAdminId: ids.teacher.id });
    expect(ok.json().headAdminId).toBe(ids.teacher.id);
    const rows = (await req("GET", "/api/admin/users")).json();
    expect(rows.find((r: { id: string }) => r.id === ids.teacher.id)).toMatchObject({ isAdmin: true, isHead: true });
    expect((await req("PUT", "/api/admin/settings", { ...s, headAdminId: null })).json().headAdminId).toBeNull();
    const late = await req("PUT", "/api/admin/settings", { ...s, morningReminderTime: "17:30" });
    expect(late.statusCode).toBe(400);
    expect(late.json().message).toContain("朝のリマインド");
  });

  it("変更できる", async () => {
    const s = (await req("GET", "/api/admin/settings")).json();
    const res = await req("PUT", "/api/admin/settings", { ...s, lessonWeekdays: [6, 1], dayEndTime: "22:00" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ lessonWeekdays: [1, 6], dayEndTime: "22:00" });
  });

  it("曜日ごとの時間帯を保存できる（土曜だけ午前も、月曜だけ早めから）", async () => {
    const s = (await req("GET", "/api/admin/settings")).json();
    expect(s.weekdayTimeRanges).toEqual({});
    const res = await req("PUT", "/api/admin/settings", {
      ...s,
      weekdayTimeRanges: {
        "6": [
          { start: "17:00", end: "21:30" },
          { start: "10:00", end: "12:00" },
        ],
        "1": [{ start: "16:00", end: "21:30" }],
        "3": [], // 空は「いつもと同じ」として落とす
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().weekdayTimeRanges).toEqual({
      "1": [{ start: "16:00", end: "21:30" }],
      "6": [
        { start: "10:00", end: "12:00" },
        { start: "17:00", end: "21:30" },
      ],
    });
    const ranges = res.json().weekdayTimeRanges;
    // 朝のリマインドは、いちばん早い曜日の最初の授業（土曜 10:00）より前
    const late = await req("PUT", "/api/admin/settings", { ...s, weekdayTimeRanges: ranges, morningReminderTime: "10:00" });
    expect(late.statusCode).toBe(400);
    expect(late.json().message).toContain("10:00");
  });

  it("曜日ごとの時間帯がおかしいと保存できない", async () => {
    const s = (await req("GET", "/api/admin/settings")).json();
    const bad = async (weekdayTimeRanges: unknown, text: string) => {
      const res = await req("PUT", "/api/admin/settings", { ...s, weekdayTimeRanges });
      expect(res.statusCode).toBe(400);
      expect(res.json().message).toContain(text);
    };
    await bad({ "6": [{ start: "12:00", end: "10:00" }] }, "終わりを始まりより後に");
    await bad({ "6": [{ start: "10:00", end: "10:20" }] }, "枠が1つも入りません");
    await bad(
      {
        "6": [
          { start: "10:00", end: "12:00" },
          { start: "11:30", end: "13:00" },
        ],
      },
      "重なっています",
    );
    expect((await req("PUT", "/api/admin/settings", { ...s, weekdayTimeRanges: { "7": [{ start: "10:00", end: "12:00" }] } })).statusCode).toBe(400);
    // 授業をしない曜日の時間帯は確認しない（残しておける）
    const ok = await req("PUT", "/api/admin/settings", { ...s, lessonWeekdays: [1, 2, 3, 4, 5], weekdayTimeRanges: { "6": [{ start: "10:00", end: "12:00" }] } });
    expect(ok.statusCode).toBe(200);
  });

  it("順番がおかしい設定は保存できない", async () => {
    const s = (await req("GET", "/api/admin/settings")).json();
    const res = await req("PUT", "/api/admin/settings", { ...s, studentOpenDayOffset: -1, studentOpenTime: "23:00" });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("生徒の提出開始");
    expect((await req("PUT", "/api/admin/settings", { ...s, dayStartTime: "25:00" })).statusCode).toBe(400);
    expect((await req("PUT", "/api/admin/settings", { ...s, lessonWeekdays: [] })).statusCode).toBe(400);
  });
});

describe("今週休み", () => {
  it("週ごとに生徒・講師を設定できる", async () => {
    const put = await req("PUT", "/api/admin/week-offs", { weekStart: "2026-12-16", userIds: [ids.student.id, ids.teacher.id] });
    expect(put.json().weekStart).toBe("2026-12-14"); // 月曜にそろえる
    const got = (await req("GET", "/api/admin/week-offs?week=2026-12-14")).json();
    expect(got.userIds.sort()).toEqual([ids.student.id, ids.teacher.id].sort());
    const other = (await req("GET", "/api/admin/week-offs?week=2026-12-21")).json();
    expect(other.userIds).toEqual([]);
  });

  it("週を指定しないと、対象の週（火〜日は次の週）", async () => {
    // テストの時計は 2026-12-07（月）9:00 → その週
    expect((await req("GET", "/api/admin/week-offs")).json().weekStart).toBe("2026-12-07");
  });
});

describe("権限", () => {
  it("管理者以外は管理APIを使えない", async () => {
    const reg = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "11", birthDate: "2010-04-15" } });
    const cookie = `sid=${reg.cookies.find((c) => c.name === "sid")!.value}`;
    for (const url of ["/api/admin/users", "/api/admin/settings", "/api/admin/assignments", "/api/admin/week-offs"]) {
      expect((await app.inject({ method: "GET", url, headers: { cookie } })).statusCode).toBe(403);
    }
    const imp = await app.inject({ method: "POST", url: "/api/admin/import/students", payload: { csv: "a", commit: true }, headers: { cookie } });
    expect(imp.statusCode).toBe(403);
  });
});

describe("管理者権限のある講師（管理者）", () => {
  const teacherBody = { familyName: "佐藤", givenName: "一郎", familyNameKana: "さとう", givenNameKana: "いちろう", email: "teacher11@example.com" };

  it("管理者権限のない講師は管理画面のAPIを使えない", async () => {
    const t = await userClient(app, "11");
    expect((await t("GET", "/api/admin/users")).statusCode).toBe(403);
    expect((await t("GET", "/api/auth/me")).json()).toMatchObject({ role: "TEACHER", isAdmin: false });
  });

  it("管理者権限を付けた講師は、管理画面のAPIも講師の画面も使える", async () => {
    expect((await req("PATCH", `/api/admin/users/${ids.teacher.id}`, { ...teacherBody, isAdmin: true })).statusCode).toBe(200);
    const rows = (await req("GET", "/api/admin/users")).json();
    expect(rows.find((r: { id: string }) => r.id === ids.teacher.id).isAdmin).toBe(true);

    const t = await userClient(app, "11");
    expect((await t("GET", "/api/auth/me")).json()).toMatchObject({ role: "TEACHER", isAdmin: true });
    expect((await t("GET", "/api/admin/users")).statusCode).toBe(200);
    expect((await t("GET", "/api/admin/settings")).statusCode).toBe(200);
    expect((await t("GET", "/api/teacher/lessons")).statusCode).toBe(200);
    // 生徒の画面は使えない
    expect((await t("GET", "/api/student/lessons")).statusCode).toBe(403);
  });

  it("新しい講師を管理者として登録できる。編集で isAdmin を省くと権限は変わらない", async () => {
    const res = await req("POST", "/api/admin/users", {
      role: "TEACHER", loginCode: "12", familyName: "鈴木", givenName: "二郎", familyNameKana: "すずき", givenNameKana: "じろう", email: "t12@example.com", isAdmin: true,
    });
    expect(res.statusCode).toBe(201);
    const id = res.json().id;
    expect((await db.user.findUniqueOrThrow({ where: { id } })).isAdmin).toBe(true);
    await req("PATCH", `/api/admin/users/${id}`, { familyName: "鈴木", givenName: "次郎", familyNameKana: "すずき", givenNameKana: "じろう", email: "t12@example.com" });
    expect((await db.user.findUniqueOrThrow({ where: { id } })).isAdmin).toBe(true);
  });

  it("CSVを取り込み直しても管理者権限は変わらない", async () => {
    await db.user.update({ where: { id: ids.teacher.id }, data: { isAdmin: true } });
    const csv = "ID,メール,姓,名,みょうじ,なまえ\n11,teacher11@example.com,佐藤,一郎,さとう,いちろう\n";
    expect((await req("POST", "/api/admin/import/teachers", { csv, commit: true })).json().applied).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.teacher.id } })).isAdmin).toBe(true);
  });

  it("生徒には管理者権限を付けられない", async () => {
    await req("PATCH", `/api/admin/users/${ids.student.id}`, {
      familyName: "山田", givenName: "花子", familyNameKana: "やまだ", givenNameKana: "はなこ", email: "student201@example.com", isAdmin: true,
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.student.id } })).isAdmin).toBe(false);
  });

  it("自分の管理者権限は外せず、自分自身の削除もできない。ほかの管理者からは外せる", async () => {
    await db.user.update({ where: { id: ids.teacher.id }, data: { isAdmin: true } });
    const t = await userClient(app, "11");
    const self = `/api/admin/users/${ids.teacher.id}`;
    expect((await t("PATCH", self, { ...teacherBody, isAdmin: false })).statusCode).toBe(400);
    expect((await t("DELETE", self)).statusCode).toBe(400);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.teacher.id } })).isAdmin).toBe(true);

    expect((await req("PATCH", self, { ...teacherBody, isAdmin: false })).statusCode).toBe(200);
    expect((await t("GET", "/api/admin/users")).statusCode).toBe(403);
  });

  it("塾長の管理者権限は外せない。塾長の講師を削除すると塾長は未設定になる", async () => {
    await db.user.update({ where: { id: ids.teacher.id }, data: { isAdmin: true } });
    await db.appSettings.update({ where: { id: 1 }, data: { headAdminId: ids.teacher.id } });
    const res = await req("PATCH", `/api/admin/users/${ids.teacher.id}`, { ...teacherBody, isAdmin: false });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("塾長");
    expect((await req("DELETE", `/api/admin/users/${ids.teacher.id}`)).statusCode).toBe(200);
    expect((await db.appSettings.findUniqueOrThrow({ where: { id: 1 } })).headAdminId).toBeNull();
  });
});
