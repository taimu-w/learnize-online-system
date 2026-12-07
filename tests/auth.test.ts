import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, resetData, setupTestApp, TEST_BIRTH_YMD } from "./helpers.js";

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

const loginStudent = (birthDate = "20100415") => post("/api/auth/login", { code: "01", birthDate });
const adminCookie = async () => cookieOf(await post("/api/auth/login", { code: ADMIN.code, password: ADMIN.password }));

describe("生徒・講師は生年月日でログインする", () => {
  it("生徒はコード＋生年月日でログインでき、はじめてのログインの日時が残る", async () => {
    const res = await loginStudent();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ role: "STUDENT", loginCode: "01" });
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: cookieOf(res) } });
    expect(me.json().loginCode).toBe("01");
    const user = await db.user.findUniqueOrThrow({ where: { id: ids.student.id } });
    expect(user.registeredAt).not.toBeNull();
  });

  it.each(["2010-04-15", "2010/4/15", "2010年4月15日", "２０１００４１５"])("いろいろな書き方を受け付ける: %s", async (birthDate) => {
    expect((await loginStudent(birthDate)).statusCode).toBe(200);
  });

  it("講師も3桁のコード＋生年月日でログインできる", async () => {
    const res = await post("/api/auth/login", { code: "101", birthDate: TEST_BIRTH_YMD });
    expect(res.json().role).toBe("TEACHER");
  });

  it("生年月日が違えばログインできない", async () => {
    const res = await loginStudent("20100416");
    expect(res.statusCode).toBe(401);
  });

  it("生年月日の書き方が読めないときは、失敗として数えず書き方を伝える", async () => {
    const res = await loginStudent("2010415");
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("INVALID_BIRTH_DATE");
    const user = await db.user.findUniqueOrThrow({ where: { id: ids.student.id } });
    expect(user.failedLoginCount).toBe(0);
  });

  it("生年月日が登録されていない生徒はログインできない（塾長に連絡）", async () => {
    await db.user.update({ where: { id: ids.student.id }, data: { birthDate: null } });
    const res = await loginStudent();
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("NO_BIRTH_DATE");
  });

  it("生徒・講師はパスワードではログインできない", async () => {
    await db.user.update({ where: { id: ids.student.id }, data: { passwordHash: "x" } });
    const res = await post("/api/auth/login", { code: "01", password: "x" });
    expect(res.statusCode).toBe(400);
  });

  it("初回登録の画面・APIはもう無い", async () => {
    const res = await post("/api/auth/register", { code: "01", familyNameKana: "やまだ", givenNameKana: "はなこ", password: "p" });
    expect(res.statusCode).toBe(404);
  });
});

describe("塾長はパスワードでログインする", () => {
  it("環境変数のコードと初期パスワードでログインできる", async () => {
    const res = await post("/api/auth/login", { code: ADMIN.code, password: ADMIN.password });
    expect(res.statusCode).toBe(200);
    expect(res.json().role).toBe("ADMIN");
  });

  it("パスワードが違えば・生年月日では、ログインできない", async () => {
    expect((await post("/api/auth/login", { code: ADMIN.code, password: "wrong" })).statusCode).toBe(401);
    expect((await post("/api/auth/login", { code: ADMIN.code, birthDate: TEST_BIRTH_YMD })).statusCode).toBe(401);
  });
});

describe("ログイン（共通）", () => {
  it("存在しないコード・桁数違いはログインできない", async () => {
    expect((await post("/api/auth/login", { code: "02", birthDate: TEST_BIRTH_YMD })).statusCode).toBe(401);
    expect((await post("/api/auth/login", { code: "12345", birthDate: TEST_BIRTH_YMD })).statusCode).toBe(400);
  });

  it("ログアウトするとセッションが使えなくなる", async () => {
    const cookie = cookieOf(await loginStudent());
    await post("/api/auth/logout", {}, cookie);
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });
});

describe("10回連続で間違えると30分ロック", () => {
  it("9回までは失敗、10回目でロックされ、正しい生年月日でも入れない。30分後に解除される", async () => {
    for (let i = 0; i < 9; i++) {
      expect((await loginStudent("20000101")).statusCode).toBe(401);
    }
    const tenth = await loginStudent("20000101");
    expect(tenth.statusCode).toBe(423);
    expect(tenth.json().lockedUntil).toBeTruthy();

    expect((await loginStudent()).statusCode).toBe(423);

    clock.advance(29 * 60 * 1000);
    expect((await loginStudent()).statusCode).toBe(423);

    clock.advance(60 * 1000);
    expect((await loginStudent()).statusCode).toBe(200);
  });

  it("途中で成功すると回数は0に戻る", async () => {
    for (let i = 0; i < 9; i++) await loginStudent("20000101");
    expect((await loginStudent()).statusCode).toBe(200);
    for (let i = 0; i < 9; i++) {
      expect((await loginStudent("20000101")).statusCode).toBe(401);
    }
  });

  it("塾長も10回でロックされる", async () => {
    for (let i = 0; i < 10; i++) await post("/api/auth/login", { code: ADMIN.code, password: "wrong" });
    expect((await post("/api/auth/login", { code: ADMIN.code, password: ADMIN.password })).statusCode).toBe(423);
  });
});

describe("塾長によるロック解除", () => {
  it("ロック中の生徒を、30分待たずに解除できる", async () => {
    for (let i = 0; i < 10; i++) await loginStudent("20000101");
    expect((await loginStudent()).statusCode).toBe(423);
    const res = await post(`/api/admin/users/${ids.student.id}/unlock`, {}, await adminCookie());
    expect(res.statusCode).toBe(200);
    expect((await loginStudent()).statusCode).toBe(200);
  });

  it("塾長以外は解除できない。パスワードリセットのAPIはもう無い", async () => {
    const studentCookie = cookieOf(await loginStudent());
    expect((await post(`/api/admin/users/${ids.teacher.id}/unlock`, {}, studentCookie)).statusCode).toBe(403);
    expect((await post(`/api/admin/users/${ids.teacher.id}/unlock`, {})).statusCode).toBe(401);
    expect((await post(`/api/admin/users/${ids.teacher.id}/reset-password`, {}, await adminCookie())).statusCode).toBe(404);
  });
});
