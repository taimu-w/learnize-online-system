import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, TEST_BIRTH, userClient } from "./helpers.js";
import { memoryStore } from "../src/server/attachments/store.js";
import { detectType, MONTHLY_FILE_LIMIT, purgeAttachments } from "../src/server/attachments/service.js";
import type { AttachmentDto, AttachmentUsage } from "../src/shared/attachment-types.js";
import type { StaffQuestion, StudentQuestion } from "../src/shared/question-types.js";

const store = memoryStore();
const { db, clock, app } = await setupTestApp({ store });
const DAY = 24 * 60 * 60 * 1000;
const MB = 1024 * 1024;

type Client = Awaited<ReturnType<typeof userClient>>;
let s1: Client, s2: Client, t1: Client, t2: Client;
let admin: Awaited<ReturnType<typeof adminClient>>;
let ids: Record<string, string>;
let cookies: Record<string, string>;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const PNG = (extra = 0) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(8 + extra).fill(0)]);
const PDF = () => new TextEncoder().encode("%PDF-1.4\n%test\n");

/** multipart の本文を手で作る */
function multipart(fileName: string, body: Uint8Array, contentType = "application/octet-stream") {
  const boundary = "----testboundary";
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, Buffer.from(body), tail]), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

async function login(code: string) {
  const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { code, birthDate: "2010-04-15" } });
  return res.cookies.find((c) => c.name === "sid")!.value;
}

const upload = (who: string, fileName: string, body: Uint8Array) => {
  const m = multipart(fileName, body);
  return app.inject({ method: "POST", url: "/api/attachments", payload: m.payload, headers: { ...m.headers, cookie: `sid=${cookies[who]}` } });
};
const uploadOk = async (who: string, fileName = "図.png", body: Uint8Array = PNG()) => {
  const r = await upload(who, fileName, body);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as AttachmentDto;
};
const view = (who: string, id: string) => app.inject({ method: "GET", url: `/api/attachments/${id}`, headers: { cookie: `sid=${cookies[who]}` } });

beforeEach(async () => {
  clock.set(new Date("2026-12-14T19:00:00+09:00"));
  store.files.clear();
  const base = await resetData(db);
  await db.user.create({
    data: { role: "STUDENT", loginCode: "202", familyName: "生徒", givenName: "二", familyNameKana: "せいと", givenNameKana: "に", email: "s2@example.com", birthDate: TEST_BIRTH, student: { create: {} } },
  });
  const te2 = await db.user.create({
    data: { role: "TEACHER", loginCode: "12", familyName: "講師", givenName: "二", familyNameKana: "こうし", givenNameKana: "に", email: "t2@example.com", birthDate: TEST_BIRTH },
  });
  ids = { t1: base.teacher.id, t2: te2.id };
  s1 = await userClient(app, "201");
  s2 = await userClient(app, "202");
  t1 = await userClient(app, "11");
  t2 = await userClient(app, "12");
  admin = await adminClient(app);
  cookies = { s1: await login("201"), s2: await login("202"), t1: await login("11"), t2: await login("12") };
});

describe("ファイルの種類と大きさ", () => {
  it("中身の先頭で種類を判定する（拡張子は見ない）", () => {
    expect(detectType(PNG())).toBe("image/png");
    expect(detectType(PDF())).toBe("application/pdf");
    expect(detectType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectType(new TextEncoder().encode("<html>"))).toBeNull();
  });

  it("画像と PDF は置ける。ほかは置けない", async () => {
    const a = await uploadOk("s1", "問題.png");
    expect(a).toMatchObject({ fileName: "問題.png", contentType: "image/png", expired: false });
    expect(store.files.size).toBe(1);
    expect((await uploadOk("s1", "a.pdf", PDF())).contentType).toBe("application/pdf");
    const bad = await upload("s1", "evil.png", new TextEncoder().encode("<script>alert(1)</script>"));
    expect(bad.statusCode).toBe(400);
  });

  it("1ファイルの上限（設定）を超えると置けない", async () => {
    await db.appSettings.update({ where: { id: 1 }, data: { attachmentMaxFileMB: 1 } });
    expect((await upload("s1", "big.png", PNG(MB))).statusCode).toBe(413);
    expect(store.files.size).toBe(0);
  });

  it("保存の合計の上限を超えると置けない", async () => {
    await db.appSettings.update({ where: { id: 1 }, data: { attachmentStorageLimitMB: 100 } });
    await db.attachment.create({ data: { storageKey: "x/1", fileName: "old.png", contentType: "image/png", size: 100 * MB - 10, createdAt: clock() } });
    const r = await upload("s1", "a.png", PNG());
    expect(r.statusCode).toBe(507);
    expect(r.json().message).toContain("上限");
    // 消えた分は数えない
    await db.attachment.updateMany({ data: { deletedAt: clock() } });
    await uploadOk("s1");
  });

  it("1か月のファイルの数の上限を超えると置けない", async () => {
    await db.attachment.createMany({
      data: Array.from({ length: MONTHLY_FILE_LIMIT }, (_, i) => ({ storageKey: `x/${i}`, fileName: "a.png", contentType: "image/png", size: 1, createdAt: clock(), deletedAt: clock() })),
    });
    expect((await upload("s1", "a.png", PNG())).statusCode).toBe(507);
    // 翌月は置ける
    clock.set(new Date("2027-01-01T00:00:00+09:00"));
    await uploadOk("s1");
  });

  it("保存先が無ければ 503。管理者もチャット用に置ける", async () => {
    const plain = await setupTestApp();
    const sid = (await plain.app.inject({ method: "POST", url: "/api/auth/login", payload: { code: "201", birthDate: "2010-04-15" } })).cookies.find((c) => c.name === "sid")!.value;
    const m = multipart("a.png", PNG());
    expect((await plain.app.inject({ method: "POST", url: "/api/attachments", payload: m.payload, headers: { ...m.headers, cookie: `sid=${sid}` } })).statusCode).toBe(503);
    const cfg = await plain.app.inject({ method: "GET", url: "/api/attachments/config", headers: { cookie: `sid=${sid}` } });
    expect(cfg.json()).toMatchObject({ enabled: false });
    await plain.app.close();
    await plain.db.$disconnect();
    expect((await admin("POST", "/api/attachments")).statusCode).toBe(400);
  });
});

describe("質問・回答に付ける・見られる人", () => {
  it("質問の添付は本人・担当の講師・管理者だけ。回答の添付は承認されたら生徒も見られる", async () => {
    const qa = await uploadOk("s1", "問題.png");
    const qid = (await s1("POST", "/api/student/questions", { body: "この問題", attachmentIds: [qa.id] })).json().id as string;
    const sq = ((await s1("GET", "/api/student/questions")).json() as StudentQuestion[])[0]!;
    expect(sq.attachments.map((a) => a.id)).toEqual([qa.id]);

    expect((await view("s1", qa.id)).statusCode).toBe(302);
    expect((await view("s2", qa.id)).statusCode).toBe(404); // 他の生徒
    expect((await view("t1", qa.id)).statusCode).toBe(404); // まだ割り当てていない
    expect((await admin("GET", `/api/attachments/${qa.id}`)).statusCode).toBe(302);

    await admin("POST", `/api/admin/questions/${qid}/assign`, { teacherId: ids.t1 });
    expect((await view("t1", qa.id)).statusCode).toBe(302);
    expect((await view("t2", qa.id)).statusCode).toBe(404);
    expect(((await t1("GET", "/api/teacher/questions")).json() as StaffQuestion[])[0]!.attachments).toHaveLength(1);

    const aa = await uploadOk("t1", "解答.pdf", PDF());
    expect((await t1("POST", `/api/teacher/questions/${qid}/answer`, { body: "解答です", attachmentIds: [aa.id] })).statusCode).toBe(200);
    expect((await view("s1", aa.id)).statusCode).toBe(404); // 承認前は見えない
    expect(((await s1("GET", "/api/student/questions")).json() as StudentQuestion[])[0]!.answerAttachments).toEqual([]);

    await admin("POST", `/api/admin/questions/${qid}/approve`);
    expect((await view("s1", aa.id)).statusCode).toBe(302);
    const after = ((await s1("GET", "/api/student/questions")).json() as StudentQuestion[])[0]!;
    expect(after.answerAttachments.map((a) => a.fileName)).toEqual(["解答.pdf"]);
  });

  it("ほかの人が置いたファイル・付け済みのファイルは付けられない。1回に5つまで", async () => {
    const other = await uploadOk("s2");
    expect((await s1("POST", "/api/student/questions", { body: "a", attachmentIds: [other.id] })).statusCode).toBe(400);
    const mine = await uploadOk("s1");
    expect((await s1("POST", "/api/student/questions", { body: "a", attachmentIds: [mine.id] })).statusCode).toBe(200);
    expect((await s1("POST", "/api/student/questions", { body: "b", attachmentIds: [mine.id] })).statusCode).toBe(400);
    const six = await Promise.all(Array.from({ length: 6 }, () => uploadOk("s1")));
    expect((await s1("POST", "/api/student/questions", { body: "c", attachmentIds: six.map((a) => a.id) })).statusCode).toBe(400);
  });
});

describe("保存期間が過ぎたら消す", () => {
  it("保存日数（初期値7日）を過ぎた添付と、1日たっても送られなかった添付を R2 から消す", async () => {
    const used = await uploadOk("s1", "used.png");
    await s1("POST", "/api/student/questions", { body: "a", attachmentIds: [used.id] });
    const unused = await uploadOk("s1", "unused.png");
    expect(store.files.size).toBe(2);

    clock.advance(DAY + 60_000);
    expect(await purgeAttachments(db, store, clock())).toBe(1);
    expect(store.files.size).toBe(1);
    expect((await db.attachment.findUniqueOrThrow({ where: { id: unused.id } })).deletedAt).not.toBeNull();

    clock.advance(6 * DAY);
    expect(await purgeAttachments(db, store, clock())).toBe(1);
    expect(store.files.size).toBe(0);
    expect((await view("s1", used.id)).statusCode).toBe(410);
    const sq = ((await s1("GET", "/api/student/questions")).json() as StudentQuestion[])[0]!;
    expect(sq.attachments[0]).toMatchObject({ fileName: "used.png", expired: true });
  });

  it("生徒を消しても、R2 のファイルは残さずに消す", async () => {
    const a = await uploadOk("s1");
    await s1("POST", "/api/student/questions", { body: "a", attachmentIds: [a.id] });
    await db.user.delete({ where: { loginCode: "201" } });
    clock.advance(DAY + 60_000);
    await purgeAttachments(db, store, clock());
    expect(store.files.size).toBe(0);
  });

  it("管理者は使用量を見られる", async () => {
    await uploadOk("s1", "a.png", PNG(100));
    const u = (await admin("GET", "/api/admin/attachments/usage")).json() as AttachmentUsage;
    expect(u).toMatchObject({ enabled: true, storedBytes: PNG(100).byteLength, monthlyFiles: 1, storageLimitMB: 5000, monthlyFileLimit: MONTHLY_FILE_LIMIT });
  });
});

describe("設定の上限", () => {
  it("合計の上限は 9,000MB、保存日数は 14日まで", async () => {
    const s = (await admin("GET", "/api/admin/settings")).json();
    expect((await admin("PUT", "/api/admin/settings", { ...s, attachmentStorageLimitMB: 10000 })).statusCode).toBe(400);
    expect((await admin("PUT", "/api/admin/settings", { ...s, attachmentRetentionDays: 15 })).statusCode).toBe(400);
    expect((await admin("PUT", "/api/admin/settings", { ...s, attachmentStorageLimitMB: 9000, attachmentRetentionDays: 14 })).statusCode).toBe(200);
  });
});

describe("R2 のURL", () => {
  it("ダウンロードのURLは署名付きで、期限とファイル名が入る", async () => {
    const { r2Store, contentDisposition } = await import("../src/server/attachments/store.js");
    const r2 = r2Store({ accountId: "acc", accessKeyId: "AKIDTEST", secretAccessKey: "secret", bucket: "learnize" });
    const url = new URL(await r2.signedUrl("attachments/2026-12/abc", { fileName: "解答.pdf", contentType: "application/pdf", expiresSec: 300 }));
    expect(url.host).toBe("acc.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/learnize/attachments/2026-12/abc");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(url.searchParams.get("response-content-disposition")).toContain("filename*=UTF-8''%E8%A7%A3%E7%AD%94.pdf");
    expect(contentDisposition('a"b.png', "image/png")).toBe(`inline; filename="a_b.png"; filename*=UTF-8''a%22b.png`);
  });
});
