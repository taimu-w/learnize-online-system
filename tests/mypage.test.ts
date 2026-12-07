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
  student = await userClient(app, "01");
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
      loginCode: "01",
      familyName: "山田",
      birthDate: "2010-04-15",
      email: "student01@example.com",
      student: { school: "架空高校", grade: "高校1年", track: "理系" },
      pendingEmail: null,
    });
  });

  it("講師も見られる（生徒だけの項目は無し）", async () => {
    const teacher = await userClient(app, "101");
    const res = await teacher("GET", "/api/me/profile");
    expect(res.json()).toMatchObject({ role: "TEACHER", loginCode: "101", email: "teacher101@example.com", student: null });
  });

  it("ログインしていなければ見られない", async () => {
    expect((await app.inject({ method: "GET", url: "/api/me/profile" })).statusCode).toBe(401);
  });
});

describe("メールアドレスの変更（確認コード）", () => {
  it("新しいアドレスに確認コードを送り、コードが合うまでは変わらない。合えば変わり、前のアドレスにお知らせを送る予定に入れる", async () => {
    const start = await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    expect(start.statusCode).toBe(200);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.to).toBe("new01@example.com");

    let user = await db.user.findUniqueOrThrow({ where: { id: ids.student.id } });
    expect(user.email).toBe("student01@example.com");
    expect((await student("GET", "/api/me/profile")).json().pendingEmail.email).toBe("new01@example.com");
    // コードは通知の記録に残さない
    expect(await db.notificationLog.count()).toBe(0);

    const ok = await student("POST", "/api/me/email/verify", { code: lastCode() });
    expect(ok.statusCode).toBe(200);
    user = await db.user.findUniqueOrThrow({ where: { id: ids.student.id } });
    expect(user.email).toBe("new01@example.com");
    expect((await student("GET", "/api/me/profile")).json().pendingEmail).toBeNull();

    const notice = await db.notificationLog.findFirstOrThrow({ where: { kind: "EMAIL_CHANGED" } });
    expect(notice.toEmail).toBe("student01@example.com");
    expect(notice.body).toContain("new01@example.com");
  });

  it("講師も同じように変更できる", async () => {
    const teacher = await userClient(app, "101");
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
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.student.id } })).email).toBe("student01@example.com");
  });

  it("30分を過ぎたコードは使えない", async () => {
    await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    const code = lastCode();
    clock.advance(30 * 60_000 + 1);
    const r = await student("POST", "/api/me/email/verify", { code });
    expect(r.json().error).toBe("EXPIRED");
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.student.id } })).email).toBe("student01@example.com");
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
    const teacher = await userClient(app, "101");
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
    expect((await student("POST", "/api/me/email/start", { email: "Student01@example.com" })).json().error).toBe("SAME_EMAIL");
    expect(mailer.sent).toHaveLength(0);
  });

  it("送れなかったときは確認待ちを残さない", async () => {
    mailer.fail.add("new01@example.com");
    const r = await student("POST", "/api/me/email/start", { email: "new01@example.com" });
    expect(r.statusCode).toBe(502);
    expect(await db.emailVerification.count()).toBe(0);
  });

  it("Gmail が未設定なら変更できない（届くか確かめられないため）", async () => {
    const s = await userClient(appNoMail, "01");
    const r = await s("POST", "/api/me/email/start", { email: "new01@example.com" });
    expect(r.statusCode).toBe(503);
    expect(r.json().error).toBe("MAIL_NOT_CONFIGURED");
  });

  it("塾長はマイページのAPIを使わない", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "9999", password: "admin-pass" } });
    const cookie = `sid=${res.cookies.find((c) => c.name === "sid")!.value}`;
    expect((await app.inject({ method: "GET", url: "/api/me/profile", headers: { cookie } })).statusCode).toBe(403);
  });
});
