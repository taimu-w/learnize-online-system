import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, resetData, setupTestApp } from "./helpers.js";

const { db, clock, app } = await setupTestApp();
let ids: Awaited<ReturnType<typeof resetData>>;

beforeEach(async () => {
  ids = await resetData(db);
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const post = (url: string, payload: object, cookie?: string) =>
  app.inject({ method: "POST", url, payload, headers: cookie ? { cookie } : {} });

function cookieOf(res: { cookies: { name: string; value: string }[] }) {
  const c = res.cookies.find((c) => c.name === "sid");
  return c ? `sid=${c.value}` : "";
}

const registerStudent = (password = "pass1") =>
  post("/api/auth/register", { code: "101", familyNameKana: "やまだ", givenNameKana: "はなこ", password });

describe("初回登録", () => {
  it("未登録の生徒がパスワードでログインしようとすると、初回登録を求められる", async () => {
    const res = await post("/api/auth/login", { code: "101", password: "x" });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("NEEDS_REGISTRATION");
  });

  it("ひらがなが合えばパスワードを設定してログインできる", async () => {
    const res = await registerStudent();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ role: "STUDENT", loginCode: "101" });
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: cookieOf(res) } });
    expect(me.json().loginCode).toBe("101");

    const login = await post("/api/auth/login", { code: "101", password: "pass1" });
    expect(login.statusCode).toBe(200);
  });

  it("みょうじかなまえの片方でも違えば登録できない", async () => {
    const res = await post("/api/auth/register", {
      code: "101",
      familyNameKana: "やまだ",
      givenNameKana: "はなこx",
      password: "p",
    });
    expect(res.statusCode).toBe(401);
    const user = await db.user.findUniqueOrThrow({ where: { id: ids.student.id } });
    expect(user.registeredAt).toBeNull();
    expect(user.passwordHash).toBeNull();
  });

  it("登録済みなら、もう一度初回登録はできない（なりすましでパスワードを上書きできない）", async () => {
    await registerStudent();
    const res = await registerStudent("other");
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("ALREADY_REGISTERED");
  });

  it("講師も2桁のコードで初回登録できる", async () => {
    const res = await post("/api/auth/register", {
      code: "01",
      familyNameKana: "さとう",
      givenNameKana: "いちろう",
      password: "t",
    });
    expect(res.json().role).toBe("TEACHER");
  });

  it("塾長のコードでは初回登録できない", async () => {
    const res = await post("/api/auth/register", {
      code: ADMIN.code,
      familyNameKana: "a",
      givenNameKana: "b",
      password: "p",
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("ログイン", () => {
  it("塾長は環境変数のコードと初期パスワードでログインできる", async () => {
    const res = await post("/api/auth/login", { code: ADMIN.code, password: ADMIN.password });
    expect(res.statusCode).toBe(200);
    expect(res.json().role).toBe("ADMIN");
  });

  it("パスワードが違えばログインできない", async () => {
    await registerStudent();
    const res = await post("/api/auth/login", { code: "101", password: "wrong" });
    expect(res.statusCode).toBe(401);
  });

  it("存在しないコード・桁数違いはログインできない", async () => {
    expect((await post("/api/auth/login", { code: "102", password: "x" })).statusCode).toBe(401);
    expect((await post("/api/auth/login", { code: "12345", password: "x" })).statusCode).toBe(400);
  });

  it("ログアウトするとセッションが使えなくなる", async () => {
    const reg = await registerStudent();
    const cookie = cookieOf(reg);
    await post("/api/auth/logout", {}, cookie);
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });
});

describe("10回連続で間違えると30分ロック", () => {
  it("9回までは失敗、10回目でロックされ、正しいパスワードでも入れない。30分後に解除される", async () => {
    await registerStudent();
    for (let i = 0; i < 9; i++) {
      expect((await post("/api/auth/login", { code: "101", password: "wrong" })).statusCode).toBe(401);
    }
    const tenth = await post("/api/auth/login", { code: "101", password: "wrong" });
    expect(tenth.statusCode).toBe(423);
    expect(tenth.json().lockedUntil).toBeTruthy();

    expect((await post("/api/auth/login", { code: "101", password: "pass1" })).statusCode).toBe(423);

    clock.advance(29 * 60 * 1000);
    expect((await post("/api/auth/login", { code: "101", password: "pass1" })).statusCode).toBe(423);

    clock.advance(60 * 1000);
    expect((await post("/api/auth/login", { code: "101", password: "pass1" })).statusCode).toBe(200);
  });

  it("途中で成功すると回数は0に戻る", async () => {
    await registerStudent();
    for (let i = 0; i < 9; i++) await post("/api/auth/login", { code: "101", password: "wrong" });
    expect((await post("/api/auth/login", { code: "101", password: "pass1" })).statusCode).toBe(200);
    for (let i = 0; i < 9; i++) {
      expect((await post("/api/auth/login", { code: "101", password: "wrong" })).statusCode).toBe(401);
    }
  });

  it("初回登録のふりがな間違いも回数に数える", async () => {
    for (let i = 0; i < 9; i++) {
      const r = await post("/api/auth/register", { code: "101", familyNameKana: "x", givenNameKana: "y", password: "p" });
      expect(r.statusCode).toBe(401);
    }
    const r = await post("/api/auth/register", { code: "101", familyNameKana: "x", givenNameKana: "y", password: "p" });
    expect(r.statusCode).toBe(423);
    expect((await registerStudent()).statusCode).toBe(423);
  });
});

describe("塾長によるパスワードのリセット", () => {
  async function adminCookie() {
    return cookieOf(await post("/api/auth/login", { code: ADMIN.code, password: ADMIN.password }));
  }

  it("リセットすると初回登録前に戻り、ログイン中のセッションも切れ、ひらがな照合からやり直せる", async () => {
    const studentCookie = cookieOf(await registerStudent());
    const res = await post(`/api/admin/users/${ids.student.id}/reset-password`, {}, await adminCookie());
    expect(res.statusCode).toBe(200);

    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: studentCookie } });
    expect(me.statusCode).toBe(401);
    expect((await post("/api/auth/login", { code: "101", password: "pass1" })).json().error).toBe("NEEDS_REGISTRATION");
    expect((await registerStudent("newpass")).statusCode).toBe(200);
  });

  it("ロック中の生徒もリセットで解除される", async () => {
    await registerStudent();
    for (let i = 0; i < 10; i++) await post("/api/auth/login", { code: "101", password: "wrong" });
    await post(`/api/admin/users/${ids.student.id}/reset-password`, {}, await adminCookie());
    expect((await registerStudent("again")).statusCode).toBe(200);
  });

  it("塾長以外はリセットできない", async () => {
    const studentCookie = cookieOf(await registerStudent());
    const res = await post(`/api/admin/users/${ids.teacher.id}/reset-password`, {}, studentCookie);
    expect(res.statusCode).toBe(403);
    const anon = await post(`/api/admin/users/${ids.teacher.id}/reset-password`, {});
    expect(anon.statusCode).toBe(401);
  });
});
