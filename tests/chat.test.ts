import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { adminClient, resetData, setupTestApp, userClient } from "./helpers.js";
import type { ChatContactsView, ChatRoomsView, ChatRoomView } from "../src/shared/chat-types.js";

const { db, clock, app } = await setupTestApp();

type Client = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) => ReturnType<typeof app.inject>;
let student: Client, teacher: Client, student2: Client, admin: Client;
let ids: Record<string, string>;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

beforeEach(async () => {
  clock.set(new Date("2026-12-14T18:00:00+09:00"));
  const base = await resetData(db);
  const s2 = await db.user.create({
    data: { role: "STUDENT", loginCode: "02", familyName: "生徒", givenName: "二", familyNameKana: "せいと", givenNameKana: "に", email: "s2@example.com", student: { create: {} } },
  });
  const adminUser = await db.user.findFirstOrThrow({ where: { role: "ADMIN" } });
  ids = { s1: base.student.id, s2: s2.id, t1: base.teacher.id, admin: adminUser.id };
  student = (await userClient(app, "01", "やまだ", "はなこ")) as Client;
  teacher = (await userClient(app, "101", "さとう", "いちろう")) as Client;
  student2 = (await userClient(app, "02", "せいと", "に")) as Client;
  admin = await adminClient(app);
});

const tick = (sec = 1) => clock.advance(sec * 1000);

async function openDirect(c: Client, userId: string): Promise<string> {
  const res = await c("POST", "/api/chat/direct", { userId });
  expect(res.statusCode).toBe(200);
  return res.json().roomId;
}

async function post(c: Client, roomId: string, body: string) {
  tick();
  const res = await c("POST", `/api/chat/rooms/${roomId}/messages`, { body });
  expect(res.statusCode).toBe(200);
  return res.json().id as string;
}

const view = async (c: Client, roomId: string) => (await c("GET", `/api/chat/rooms/${roomId}`)).json() as ChatRoomView;
const unread = async (c: Client) => (await c("GET", "/api/chat/unread")).json().count as number;

describe("1対1のチャット", () => {
  it("誰とでも始められ、同じ2人なら同じ部屋になる", async () => {
    const r1 = await openDirect(student, ids.t1);
    const r2 = await openDirect(teacher, ids.s1);
    expect(r2).toBe(r1);
    // 生徒どうし、講師と塾長も
    await openDirect(student, ids.s2);
    await openDirect(teacher, ids.admin);
    const contacts = (await student("GET", "/api/chat/contacts")).json() as ChatContactsView;
    expect(contacts.people.map((p) => p.id).sort()).toEqual([ids.s2, ids.t1, ids.admin].sort());
  });

  it("自分とのチャットは作れない", async () => {
    const res = await student("POST", "/api/chat/direct", { userId: ids.s1 });
    expect(res.statusCode).toBe(400);
  });

  it("発言・未読・既読", async () => {
    const room = await openDirect(student, ids.t1);
    const m1 = await post(student, room, "こんにちは");
    await post(student, room, "質問があります");
    expect(await unread(teacher)).toBe(2);
    // 開く前は、生徒から見て未読
    tick();
    let sv = await view(student, room);
    expect(sv.messages.map((m) => m.body)).toEqual(["こんにちは", "質問があります"]);
    expect(sv.messages.every((m) => m.mine && m.readCount === 0)).toBe(true);

    const list = (await teacher("GET", "/api/chat/rooms")).json() as ChatRoomsView;
    expect(list.rooms[0]).toMatchObject({ id: room, title: "山田 花子", unread: 2, lastMessage: { body: "質問があります" } });

    // 講師が開くと既読になる
    tick();
    const tv = await view(teacher, room);
    expect(tv.messages[0]).toMatchObject({ id: m1, mine: false, senderName: "山田 花子" });
    expect(await unread(teacher)).toBe(0);
    sv = await view(student, room);
    expect(sv.messages.every((m) => m.readCount === 1)).toBe(true);
  });

  it("関係のない人は読めず、書けない", async () => {
    const room = await openDirect(student, ids.t1);
    expect((await student2("GET", `/api/chat/rooms/${room}`)).statusCode).toBe(404);
    expect((await student2("POST", `/api/chat/rooms/${room}/messages`, { body: "x" })).statusCode).toBe(404);
    const list = (await student2("GET", "/api/chat/rooms")).json() as ChatRoomsView;
    expect(list.rooms).toEqual([]);
  });

  it("空・長すぎるメッセージは送れない", async () => {
    const room = await openDirect(student, ids.t1);
    expect((await student("POST", `/api/chat/rooms/${room}/messages`, { body: "   " })).statusCode).toBe(400);
    expect((await student("POST", `/api/chat/rooms/${room}/messages`, { body: "あ".repeat(4001) })).statusCode).toBe(400);
  });

  it("ログインしていなければ使えない", async () => {
    expect((await app.inject({ method: "GET", url: "/api/chat/rooms" })).statusCode).toBe(401);
  });
});

describe("編集と削除", () => {
  it("自分の発言だけ直せて、消すと本文が消える", async () => {
    const room = await openDirect(student, ids.t1);
    const m = await post(student, room, "まちがい");
    expect((await teacher("PATCH", `/api/chat/messages/${m}`, { body: "x" })).statusCode).toBe(403);
    expect((await teacher("DELETE", `/api/chat/messages/${m}`)).statusCode).toBe(403);

    tick();
    expect((await student("PATCH", `/api/chat/messages/${m}`, { body: "なおした" })).statusCode).toBe(200);
    let tv = await view(teacher, room);
    expect(tv.messages[0]).toMatchObject({ body: "なおした", deleted: false });
    expect(tv.messages[0].editedAt).not.toBeNull();

    expect((await student("DELETE", `/api/chat/messages/${m}`)).statusCode).toBe(200);
    tv = await view(teacher, room);
    expect(tv.messages[0]).toMatchObject({ body: "", deleted: true });
    const stored = await db.chatMessage.findUniqueOrThrow({ where: { id: m } });
    expect(stored.body).toBe("");
    // 消したものは直せない
    expect((await student("PATCH", `/api/chat/messages/${m}`, { body: "y" })).statusCode).toBe(400);
  });

  it("消した発言は未読に数えない", async () => {
    const room = await openDirect(student, ids.t1);
    const m = await post(student, room, "送りまちがい");
    expect(await unread(teacher)).toBe(1);
    await student("DELETE", `/api/chat/messages/${m}`);
    expect(await unread(teacher)).toBe(0);
  });
});

describe("グループ（塾長だけが作れる）", () => {
  it("塾長が作り、メンバーが読み書きできる。既読は人数で出る", async () => {
    expect((await teacher("POST", "/api/chat/groups", { name: "講師", memberIds: [ids.t1, ids.s1] })).statusCode).toBe(403);
    const res = await admin("POST", "/api/chat/groups", { name: "数学の連絡", memberIds: [ids.admin, ids.t1, ids.s1, ids.s2] });
    expect(res.statusCode).toBe(200);
    const room = res.json().roomId as string;

    const m = await post(admin, room, "来週の連絡です");
    expect(await unread(student)).toBe(1);
    tick();
    await view(student, room);
    await view(teacher, room);
    const av = await view(admin, room);
    expect(av.room).toMatchObject({ kind: "GROUP", title: "数学の連絡" });
    expect(av.messages.find((x) => x.id === m)!.readCount).toBe(2);
    await post(student2, room, "わかりました");
  });

  it("名前とメンバーを変えられる。外れた人は読めなくなり、入った人は前の発言を未読にしない", async () => {
    const room = (await admin("POST", "/api/chat/groups", { name: "A", memberIds: [ids.admin, ids.t1, ids.s1] })).json().roomId;
    await post(admin, room, "1つめ");
    tick();
    const res = await admin("PUT", `/api/chat/groups/${room}`, { name: "B", memberIds: [ids.admin, ids.t1, ids.s2] });
    expect(res.statusCode).toBe(200);
    expect((await student("GET", `/api/chat/rooms/${room}`)).statusCode).toBe(404);
    expect(await unread(student2)).toBe(0);
    const v = await view(student2, room);
    expect(v.room.title).toBe("B");
    expect(v.messages.map((x) => x.body)).toEqual(["1つめ"]);
  });

  it("メンバーが1人以下・名前が空のグループは作れない", async () => {
    expect((await admin("POST", "/api/chat/groups", { name: "A", memberIds: [ids.admin] })).statusCode).toBe(400);
    expect((await admin("POST", "/api/chat/groups", { name: " ", memberIds: [ids.admin, ids.s1] })).statusCode).toBe(400);
    expect((await admin("POST", "/api/chat/groups", { name: "A", memberIds: [ids.admin, "nobody"] })).statusCode).toBe(400);
  });

  it("消すと発言も消える", async () => {
    const room = (await admin("POST", "/api/chat/groups", { name: "A", memberIds: [ids.admin, ids.s1] })).json().roomId;
    await post(student, room, "x");
    expect((await admin("DELETE", `/api/chat/groups/${room}`)).statusCode).toBe(200);
    expect(await db.chatMessage.count()).toBe(0);
    // 1対1は「グループの削除」では消せない
    const direct = await openDirect(student, ids.t1);
    expect((await admin("DELETE", `/api/chat/groups/${direct}`)).statusCode).toBe(404);
  });
});

describe("塾長は内容を読める", () => {
  it("参加していない部屋も一覧に出て読めるが、書けず、既読にもならない", async () => {
    const room = await openDirect(student, ids.t1);
    await post(student, room, "先生へ");

    const mine = (await admin("GET", "/api/chat/rooms")).json() as ChatRoomsView;
    expect(mine.rooms).toEqual([]);
    const all = (await admin("GET", "/api/chat/rooms?all=1")).json() as ChatRoomsView;
    expect(all.rooms[0]).toMatchObject({ id: room, isMember: false, title: "佐藤 一郎 と 山田 花子", unread: 0 });

    const v = await view(admin, room);
    expect(v.canPost).toBe(false);
    expect(v.messages[0].body).toBe("先生へ");
    expect(v.messages[0].readCount).toBe(0);
    expect((await admin("POST", `/api/chat/rooms/${room}/messages`, { body: "x" })).statusCode).toBe(403);
    // 塾長以外は all を付けても自分の部屋だけ
    const t = (await student2("GET", "/api/chat/rooms?all=1")).json() as ChatRoomsView;
    expect(t.rooms).toEqual([]);
  });
});

describe("古い発言の読み込み", () => {
  it("100件ずつ読み込む", async () => {
    const room = await openDirect(student, ids.t1);
    const start = clock().getTime();
    await db.chatMessage.createMany({
      data: Array.from({ length: 130 }, (_, i) => ({
        roomId: room,
        senderId: ids.s1,
        body: `m${i}`,
        createdAt: new Date(start + i * 1000),
      })),
    });
    tick(200);
    const first = await view(teacher, room);
    expect(first.messages).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    expect(first.messages[0].body).toBe("m30");
    const older = (await teacher("GET", `/api/chat/rooms/${room}?before=${first.messages[0].id}`)).json() as ChatRoomView;
    expect(older.messages.map((m) => m.body)).toEqual(Array.from({ length: 30 }, (_, i) => `m${i}`));
    expect(older.hasMore).toBe(false);
  });
});

describe("利用者の削除", () => {
  it("消した利用者の発言と参加も消える", async () => {
    const room = await openDirect(student, ids.t1);
    await post(student, room, "x");
    await admin("DELETE", `/api/admin/users/${ids.s1}`);
    expect(await db.chatMessage.count()).toBe(0);
    const v = await view(teacher, room);
    expect(v.room.title).toBe("（削除された利用者）");
  });
});
