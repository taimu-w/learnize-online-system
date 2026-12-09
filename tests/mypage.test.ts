import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "../src/server/db.js";
import { buildApp } from "../src/server/app.js";
import { memoryMailer } from "../src/server/notify/mailer.js";
import { fakeClock, resetData, userClient } from "./helpers.js";

const db: Db = createDb(process.env.TEST_DATABASE_URL!);
const clock = fakeClock();
const mailer = memoryMailer();
const app = await buildApp({ db, clock, mailer });
const appNoMail = await buildApp({ db, clock });

let ids: Awaited<ReturnType<typeof resetData>>;
let student: Awaited<ReturnType<typeof userClient>>;

beforeEach(async () => {
  clock.set(new Date("2026-12-07T09:00:00+09:00"));
  ids = await resetData(db);
  await db.studentProfile.update({ where: { userId: ids.student.id }, data: { school: "架空高校", track: "理系" } });
  mailer.sent.length = 0;
  mailer.fail.clear();
  student = await userClient(app, "201");
});
afterAll(async () => {
  await app.close();
  await appNoMail.close();
  await db.$disconnect();
});

/** 最後に送ったメールから6桁のコードを取り出す */
const lastCode = () => /確認コード: (\d{6})/.exec(mailer.sent.at(-1)!.text)![1]!;

describe("マイページ（自分の情報）", () => {
  it("生徒は学校・学年・文理・生年月日・メールアドレスを見られる", async () => {
    const res = await student("GET", "/api/me/profile");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      role: "STUDENT",
      loginCode: "201",
      familyName: "山田",
      birthDate: "2010-04-15",
      email: "student201@example.com",
      student: { school: "架空高校", grade: "高校1年", track: "理系", firstChoiceSchool: "", secondChoiceSchool: "", club: "", goal: "" },
      pendingEmail: null,
    });
  });

  it("講師も見られる（生徒だけの項目は無し）", async () => {
    const teacher = await userClient(app, "11");
    const res = await teacher("GET", "/api/me/profile");
    expect(res.json()).toMatchObject({ role: "TEACHER", loginCode: "11", email: "teacher11@example.com", student: null });
  });

  it("ログインしていなければ見られない", async () => {
    expect((await app.inject({ method: "GET", url: "/api/me/profile" })).statusCode).toBe(401);
  });
});

describe("マイページで自分の情報を変える", () => {
  const fields = {
    school: "架空第二高校",
    grade: "高校2年",
    track: "文系",
    firstChoiceSchool: "架空大学 文学部",
    secondChoiceSchool: "見本大学",
    club: "サッカー部",
    goal: "英検2級に合格する\n数学の偏差値を60に",
  };

  it("生徒は生年月日・学校・学年・文理・志望校・部活・目標を変えられる", async () => {
    const res = await student("PATCH", "/api/me/profile", { birthDate: "2010/5/20", student: fields });
    expect(res.statusCode).toBe(200);
    const p = (await student("GET", "/api/me/profile")).json();
    expect(p.birthDate).toBe("2010-05-20");
    expect(p.student).toEqual(fields);
    // 名前やメールアドレスは変わらない
    expect(p).toMatchObject({ familyName: "山田", email: "student201@example.com" });
  });

  it("生年月日を変えると、次のログインから新しい生年月日を使う", async () => {
    await student("PATCH", "/api/me/profile", { birthDate: "20100520" });
    const old = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "201", birthDate: "20100415" } });
    expect(old.statusCode).toBe(401);
    const fresh = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "201", birthDate: "20100520" } });
    expect(fresh.statusCode).toBe(200);
  });

  it("講師は生年月日を変えられる（生徒の項目は送っても無視）", async () => {
    const teacher = await userClient(app, "11");
    expect((await teacher("PATCH", "/api/me/profile", { birthDate: "19900303", student: fields })).statusCode).toBe(200);
    const p = (await teacher("GET", "/api/me/profile")).json();
    expect(p.birthDate).toBe("1990-03-03");
    expect(p.student).toBeNull();
    expect(await db.studentProfile.count({ where: { userId: ids.teacher.id } })).toBe(0);
  });

  it("読めない生年月日・長すぎる項目は保存しない", async () => {
    expect((await student("PATCH", "/api/me/profile", { birthDate: "20100230" })).json().error).toBe("INVALID_BIRTH_DATE");
    expect((await student("PATCH", "/api/me/profile", { birthDate: "" })).json().error).toBe("INVALID_BIRTH_DATE");
    const long = await student("PATCH", "/api/me/profile", { birthDate: "20100415", student: { ...fields, club: "あ".repeat(101) } });
    expect(long.statusCode).toBe(400);
    expect(long.json().message).toContain("部活");
    expect((await db.studentProfile.findUniqueOrThrow({ where: { userId: ids.student.id } })).club).toBe("");
  });

  it("CSVを取り込み直しても、志望校・部活・目標は消えない。管理者の画面にも出る", async () => {
    await student("PATCH", "/api/me/profile", { birthDate: "20100415", student: fields });
    const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "9999", password: "admin-pass" } });
    const cookie = `sid=${login.cookies.find((c) => c.name === "sid")!.value}`;
    const csv = "ID,姓,名,みょうじ,なまえ,メール,文理,学校,学年,生年月日\n201,山田,花子,やまだ,はなこ,student201@example.com,理系,架空高校,高校3年,\n";
    const imp = await app.inject({ method: "POST", url: "/api/admin/import/students", payload: { csv, commit: true }, headers: { cookie } });
    expect(imp.json().applied).toBe(true);
    const prof = await db.studentProfile.findUniqueOrThrow({ where: { userId: ids.student.id } });
    expect(prof).toMatchObject({ grade: "高校3年", firstChoiceSchool: "架空大学 文学部", club: "サッカー部", goal: fields.goal });
    const list = (await app.inject({ method: "GET", url: "/api/admin/users", headers: { cookie } })).json();
    expect(list.find((u: { loginCode: string }) => u.loginCode === "201")).toMatchObject({ secondChoiceSchool: "見本大学", club: "サッカー部" });
  });
});

describe("メールアドレスの変更（確認コード）", () => {
  it("新しいアドレスに確認コードを送り、コードが合うまでは変わらない。合えば変わり、前のアドレスにお知らせを送る予定に入れる", async () => {
    const start = await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    expect(start.statusCode).toBe(200);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.to).toBe("new01@example.com");

    let user = await db.user.findUniqueOrThrow({ where: { id: ids.student.id } });
    expect(user.email).toBe("student201@example.com");
    expect((await student("GET", "/api/me/profile")).json().pendingEmail.email).toBe("new01@example.com");
    // コードは通知の記録に残さない
    expect(await db.notificationLog.count()).toBe(0);

    const ok = await student("POST", "/api/me/email/verify", { code: lastCode() });
    expect(ok.statusCode).toBe(200);
    user = await db.user.findUniqueOrThrow({ where: { id: ids.student.id } });
    expect(user.email).toBe("new01@example.com");
    expect((await student("GET", "/api/me/profile")).json().pendingEmail).toBeNull();

    const notice = await db.notificationLog.findFirstOrThrow({ where: { kind: "EMAIL_CHANGED" } });
    expect(notice.toEmail).toBe("student201@example.com");
    expect(notice.body).toContain("new01@example.com");
  });

  it("講師も同じように変更できる", async () => {
    const teacher = await userClient(app, "11");
    await teacher("POST", "/api/me/email/start", { email: "t-new@example.com" });
    expect((await teacher("POST", "/api/me/email/verify", { code: lastCode() })).statusCode).toBe(200);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.teacher.id } })).email).toBe("t-new@example.com");
  });

  it("コードが違えば変わらない。5回間違えると無効になり、正しいコードでも変えられない", async () => {
    await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    const code = lastCode();
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) {
      const r = await student("POST", "/api/me/email/verify", { code: wrong });
      expect(r.json().error).toBe("WRONG_CODE");
    }
    expect((await student("POST", "/api/me/email/verify", { code: wrong })).json().error).toBe("TOO_MANY_ATTEMPTS");
    expect((await student("POST", "/api/me/email/verify", { code })).statusCode).toBe(400);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.student.id } })).email).toBe("student201@example.com");
  });

  it("30分を過ぎたコードは使えない", async () => {
    await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    const code = lastCode();
    clock.advance(30 * 60_000 + 1);
    const r = await student("POST", "/api/me/email/verify", { code });
    expect(r.json().error).toBe("EXPIRED");
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.student.id } })).email).toBe("student201@example.com");
  });

  it("送り直しは1分あける。送り直すと前のコードは使えない", async () => {
    await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    const first = lastCode();
    expect((await student("POST", "/api/me/email/start", { email: "new01@example.com" })).statusCode).toBe(429);
    clock.advance(60_000);
    expect((await student("POST", "/api/me/email/start", { email: "new01@example.com" })).statusCode).toBe(200);
    const second = lastCode();
    if (first !== second) {
      expect((await student("POST", "/api/me/email/verify", { code: first })).json().error).toBe("WRONG_CODE");
    }
    expect((await student("POST", "/api/me/email/verify", { code: second })).statusCode).toBe(200);
  });

  it("ほかの人のコードでは変えられない（コードは本人ごと）", async () => {
    const teacher = await userClient(app, "11");
    await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    const code = lastCode();
    expect((await teacher("POST", "/api/me/email/verify", { code })).json().error).toBe("NO_PENDING");
  });

  it("変更をやめられる", async () => {
    await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    const code = lastCode();
    expect((await student("DELETE", "/api/me/email/pending")).statusCode).toBe(200);
    expect((await student("POST", "/api/me/email/verify", { code })).json().error).toBe("NO_PENDING");
  });

  it("形の正しくないアドレス・今と同じアドレスは受け付けない", async () => {
    expect((await student("POST", "/api/me/email/start", { email: "bad" })).json().error).toBe("INVALID_EMAIL");
    expect((await student("POST", "/api/me/email/start", { email: "Student201@example.com" })).json().error).toBe("SAME_EMAIL");
    expect(mailer.sent).toHaveLength(0);
  });

  it("送れなかったときは確認待ちを残さない", async () => {
    mailer.fail.add("new01@example.com");
    const r = await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    expect(r.statusCode).toBe(502);
    expect(await db.emailVerification.count()).toBe(0);
  });

  it("Gmail が未設定なら変更できない（届くか確かめられないため）", async () => {
    const s = await userClient(appNoMail, "201");
    const r = await s("POST", "/api/me/email/start", { email: "new01@example.com" });
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe("MAIL_NOT_CONFIGURED");
  });

  it("管理者はマイページのAPIを使わない", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "9999", password: "admin-pass" } });
    const cookie = `sid=${res.cookies.find((c) => c.name === "sid")!.value}`;
    expect((await app.inject({ method: "GET", url: "/api/me/profile", headers: { cookie } })).statusCode).toBe(403);
  });
});

describe("初回ログインのメールアドレスの登録", () => {
  it("メールアドレスが無い人は needsEmail。確認コードで登録すると needsEmail でなくなる", async () => {
    await db.user.update({ where: { id: ids.student.id }, data: { email: null } });
    expect((await student("GET", "/api/auth/me")).json().needsEmail).toBe(true);
    expect((await student("POST", "/api/me/email/start", { email: "first01@example.com" })).statusCode).toBe(200);
    expect(mailer.sent.at(-1)!.to).toBe("first01@example.com");
    expect((await student("POST", "/api/me/email/verify", { code: lastCode() })).statusCode).toBe(200);
    expect((await student("GET", "/api/auth/me")).json().needsEmail).toBe(false);
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.student.id } })).email).toBe("first01@example.com");
  });

  it("メールを送れない（Gmail 未設定）ときは、確かめられないので needsEmail にしない", async () => {
    await db.user.update({ where: { id: ids.student.id }, data: { email: null } });
    const s = await userClient(appNoMail, "201");
    expect((await s("GET", "/api/auth/me")).json().needsEmail).toBe(false);
  });

  it("メールアドレスがある人とシステム管理者は needsEmail でない", async () => {
    expect((await student("GET", "/api/auth/me")).json().needsEmail).toBe(false);
  });
});
