import { createDb, type Db } from "../src/server/db.js";
import { buildApp } from "../src/server/app.js";
import { ensureAdmin } from "../src/server/auth/admin-bootstrap.js";
import { ensureDefaults } from "../src/server/bootstrap.js";
import type { FileStore } from "../src/server/attachments/store.js";
import { recordingNotifier } from "../src/server/notify/notifier.js";
import type { DailyProvider } from "../src/server/rtc/daily.js";

/** 時刻を自由に進められる時計 */
export function fakeClock(start = new Date("2026-12-07T09:00:00+09:00")) {
  let now = start.getTime();
  const clock = () => new Date(now);
  clock.advance = (ms: number) => {
    now += ms;
  };
  clock.set = (d: Date) => {
    now = d.getTime();
  };
  return clock;
}

export const ADMIN = { code: "9999", password: "admin-pass" };
/** テスト用の生徒・講師の生年月日（ログインに使う）。架空の値 */
export const TEST_BIRTH_YMD = "2010-04-15";
export const TEST_BIRTH = new Date(`${TEST_BIRTH_YMD}T00:00:00Z`);

export async function setupTestApp(opts: { store?: FileStore; daily?: DailyProvider } = {}) {
  const db: Db = createDb(process.env.TEST_DATABASE_URL!);
  const clock = fakeClock();
  const notifier = recordingNotifier();
  const app = await buildApp({ db, clock, notifier, store: opts.store, daily: opts.daily });
  return { db, clock, app, notifier };
}

/** テストの前にデータを空にし、管理者とダミーの生徒・講師を作る（実名は使わない） */
export async function resetData(db: Db) {
  await db.$executeRawUnsafe(
    `TRUNCATE "User", "Subject", "Week", "AppSettings", "SpaceSettings", "JobRun", "RelayUsage" CASCADE`,
  );
  await ensureAdmin(db, { ADMIN_LOGIN_CODE: ADMIN.code, ADMIN_INITIAL_PASSWORD: ADMIN.password });
  await ensureDefaults(db);
  const student = await db.user.create({
    data: {
      role: "STUDENT",
      loginCode: "01",
      familyName: "山田",
      givenName: "花子",
      familyNameKana: "やまだ",
      givenNameKana: "はなこ",
      email: "student01@example.com",
      birthDate: TEST_BIRTH,
      student: { create: { grade: "高校1年" } },
    },
  });
  const teacher = await db.user.create({
    data: {
      role: "TEACHER",
      loginCode: "101",
      familyName: "佐藤",
      givenName: "一郎",
      familyNameKana: "さとう",
      givenNameKana: "いちろう",
      email: "teacher101@example.com",
      birthDate: TEST_BIRTH,
    },
  });
  return { student, teacher };
}

type InjectApp = Awaited<ReturnType<typeof setupTestApp>>["app"];

/** 管理者でログインし、Cookie付きでリクエストする関数を返す */
export async function adminClient(app: InjectApp) {
  const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code: ADMIN.code, password: ADMIN.password } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  return (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, headers: { cookie: `sid=${sid}` } });
}

/** 指定のコードと生年月日でログインし、Cookie付きでリクエストする関数を返す */
export async function userClient(app: InjectApp, code: string, birthDate = TEST_BIRTH_YMD) {
  const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code, birthDate } });
  if (res.statusCode !== 200) throw new Error(`ログインできません: ${res.body}`);
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  return (method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, headers: { cookie: `sid=${sid}` } });
}
