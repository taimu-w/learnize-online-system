import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type WebSocket from "ws";
import { ADMIN, resetData, setupTestApp, TEST_BIRTH, TEST_BIRTH_YMD } from "./helpers.js";
import { blocked, doorRect, findPath, MEETING_ROOM_COUNT, meetingDoorRect, SPAWN, straightPath, zoneAt, ZONES } from "../src/shared/study-map.js";
import { jstDateTime } from "../src/shared/time.js";
import { HAIR_STYLE_IDS } from "../src/shared/avatar-look.js";
import { roomWindow } from "../src/server/rooms/window.js";
import { studyRoomStatus } from "../src/server/space/hours.js";
import { computeTalkGroups } from "../src/server/space/talk-groups.js";
import { applyWbOp, emptyBoard, hitItem, WB_MAX_IMAGE_CHARS, WB_MAX_IMAGE_TOTAL, WbOpSchema, type WbOp } from "../src/shared/whiteboard.js";
import type { ClientMsg, ServerMsg } from "../src/shared/realtime-types.js";
import type { AdminRoomsView, LessonRoomView, StudySpaceView } from "../src/shared/room-types.js";

const { db, clock, app } = await setupTestApp();
const at = (d: string, t: string) => jstDateTime(d, t);
const START = at("2026-12-15", "18:00");
const END = at("2026-12-15", "18:30");
const S = { roomOpenMinutesBefore: 5, roomCloseMinutesAfterLeave: 20 };
const MIN = 60_000;

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

// ───────── 純粋な関数 ─────────

describe("ルームを開けておく時間", () => {
  const lesson = { startAt: START, endAt: END };
  it("開始5分前から入れる", () => {
    expect(roomWindow(lesson, [], S, new Date(START.getTime() - 6 * MIN)).state).toBe("before");
    expect(roomWindow(lesson, [], S, new Date(START.getTime() - 5 * MIN)).state).toBe("open");
  });
  it("誰も来なければ、予定の終了の20分後に閉じる", () => {
    expect(roomWindow(lesson, [], S, new Date(END.getTime() + 19 * MIN)).state).toBe("open");
    expect(roomWindow(lesson, [], S, new Date(END.getTime() + 20 * MIN)).state).toBe("closed");
  });
  it("入室中は閉じない。両方が退室した20分後に閉じる", () => {
    const inside = [{ role: "STUDENT" as const, enteredAt: START, leftAt: null }];
    const w = roomWindow(lesson, inside, S, new Date(END.getTime() + 60 * MIN));
    expect(w.state).toBe("open");
    expect(w.closesAt).toBeNull();
    const left = new Date(END.getTime() + 15 * MIN);
    const visits = [
      { role: "STUDENT" as const, enteredAt: START, leftAt: left },
      { role: "TEACHER" as const, enteredAt: START, leftAt: new Date(END.getTime() + 10 * MIN) },
    ];
    expect(roomWindow(lesson, visits, S, new Date(left.getTime() + 19 * MIN)).state).toBe("open");
    expect(roomWindow(lesson, visits, S, new Date(left.getTime() + 20 * MIN)).state).toBe("closed");
  });
  it("終了前に両方が退室しても、閉じるのは予定の終了の20分後", () => {
    const visits = [{ role: "TEACHER" as const, enteredAt: START, leftAt: new Date(START.getTime() + 5 * MIN) }];
    expect(roomWindow(lesson, visits, S, new Date(END.getTime() + 10 * MIN)).state).toBe("open");
  });
  it("管理者の入室は閉じる判定に使わない", () => {
    const visits = [{ role: "ADMIN" as const, enteredAt: START, leftAt: null }];
    expect(roomWindow(lesson, visits, S, new Date(END.getTime() + 30 * MIN)).state).toBe("closed");
  });
});

describe("自習室を開く時間", () => {
  const hours = [{ weekday: 2, open: "15:00", close: "22:00" }]; // 火曜だけ
  it("開いている時間と、次に開く時刻", () => {
    expect(studyRoomStatus(hours, at("2026-12-15", "15:00")).open).toBe(true);
    expect(studyRoomStatus(hours, at("2026-12-15", "21:59")).closesAt).toEqual(at("2026-12-15", "22:00"));
    const before = studyRoomStatus(hours, at("2026-12-15", "14:00"));
    expect(before.open).toBe(false);
    expect(before.nextOpensAt).toEqual(at("2026-12-15", "15:00"));
    expect(studyRoomStatus(hours, at("2026-12-15", "22:00")).nextOpensAt).toEqual(at("2026-12-22", "15:00"));
    expect(studyRoomStatus([], at("2026-12-15", "16:00"))).toEqual({ open: false, closesAt: null, nextOpensAt: null });
  });
});

describe("自習室の話せるグループ", () => {
  const p = (id: string, x: number, y = 0, quiet = false) => ({ id, x, y, quiet });
  it("近い人どうしがグループになる。遠い人は入らない", () => {
    expect(computeTalkGroups([p("a", 0), p("b", 100), p("c", 1000)], [], 170, 3)).toEqual([["a", "b"]]);
  });
  it("同時に話せるのは3人まで", () => {
    const g = computeTalkGroups([p("a", 0), p("b", 50), p("c", 100), p("d", 150)], [], 170, 3);
    expect(Math.max(...g.map((x) => x.length))).toBeLessThanOrEqual(3);
    expect(g.flat()).toHaveLength(g.flat().length);
    expect(g.find((x) => x.length === 3)).toBeTruthy();
  });
  it("話さない人は入らない", () => {
    expect(computeTalkGroups([p("a", 0), p("b", 50, 0, true)], [], 170, 3)).toEqual([]);
  });
  it("話している途中は、少し離れても切れない（1.25倍まで）", () => {
    expect(computeTalkGroups([p("a", 0), p("b", 200)], [["a", "b"]], 170, 3)).toEqual([["a", "b"]]);
    expect(computeTalkGroups([p("a", 0), p("b", 220)], [["a", "b"]], 170, 3)).toEqual([]);
  });
  it("満員のグループには入らず、別のグループを作る", () => {
    const g = computeTalkGroups([p("a", 0), p("b", 10), p("c", 20), p("d", 30), p("e", 40)], [["a", "b", "c"]], 170, 3);
    expect(g).toEqual([["a", "b", "c"], ["d", "e"]]);
  });
});

describe("ホワイトボード", () => {
  const stroke = (id: string, page = 0) => ({ id, page, kind: "stroke" as const, tool: "pen" as const, color: "#0f172a", width: 4, points: [0, 0, 100, 0] });
  it("置く・消す・ページを消す・ページを足す", () => {
    let b = emptyBoard();
    b = applyWbOp(b, { op: "add", item: stroke("a") })!;
    expect(applyWbOp(b, { op: "add", item: stroke("b", 1) })).toBeNull(); // まだ無いページ
    b = applyWbOp(b, { op: "addPage" })!;
    b = applyWbOp(b, { op: "add", item: stroke("b", 1) })!;
    expect(b.items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(applyWbOp(b, { op: "remove", ids: ["a"] })!.items.map((i) => i.id)).toEqual(["b"]);
    expect(applyWbOp(b, { op: "clear", page: 1 })!.items.map((i) => i.id)).toEqual(["a"]);
  });
  it("文字は色・大きさ・太字を持てる（太字の欄が無い前の文字も受け付ける）", () => {
    const text = { id: "t1", page: 0, kind: "text" as const, x: 10, y: 10, text: "見出し", color: "#dc2626", size: 80 };
    expect(WbOpSchema.safeParse({ op: "add", item: text }).success).toBe(true);
    const bold = WbOpSchema.parse({ op: "update", item: { ...text, size: 110, bold: true } });
    let b = applyWbOp(emptyBoard(), { op: "add", item: text })!;
    b = applyWbOp(b, bold)!;
    expect(b.items[0]).toMatchObject({ kind: "text", size: 110, bold: true, color: "#dc2626" });
    expect(WbOpSchema.safeParse({ op: "add", item: { ...text, bold: "yes" } }).success).toBe(false);
    expect(WbOpSchema.safeParse({ op: "add", item: { ...text, size: 400 } }).success).toBe(false);
  });
  it("消しゴムが線に触れるか", () => {
    expect(hitItem(stroke("a"), 50, 5, 4)).toBe(true);
    expect(hitItem(stroke("a"), 50, 30, 4)).toBe(false);
  });

  const image = (id: string, chars = 100) => ({ id, page: 0, kind: "image" as const, x: 10, y: 20, w: 300, h: 200, src: `data:image/png;base64,${"A".repeat(chars)}` });
  it("画像を置き、frame で位置と大きさだけを変える", () => {
    let b = applyWbOp(emptyBoard(), { op: "add", item: image("img") })!;
    b = applyWbOp(b, { op: "frame", id: "img", x: 50, y: 60, w: 600, h: 400 })!;
    expect(b.items[0]).toMatchObject({ kind: "image", x: 50, y: 60, w: 600, h: 400 });
    expect((b.items[0] as { src: string }).src).toBe(image("img").src); // データはそのまま
    // 画像でない物・無い物には当てない
    b = applyWbOp(b, { op: "add", item: stroke("s") })!;
    expect(applyWbOp(b, { op: "frame", id: "s", x: 0, y: 0, w: 100, h: 100 })).toBeNull();
    expect(applyWbOp(b, { op: "frame", id: "none", x: 0, y: 0, w: 100, h: 100 })).toBeNull();
    expect(hitItem(b.items[0], 100, 100, 0)).toBe(true);
    expect(hitItem(b.items[0], 700, 100, 0)).toBe(false);
  });
  it("画像の合計の大きさに上限がある", () => {
    let b = emptyBoard();
    const n = Math.floor(WB_MAX_IMAGE_TOTAL / WB_MAX_IMAGE_CHARS);
    for (let i = 0; i < n; i++) b = applyWbOp(b, { op: "add", item: image(`i${i}`, WB_MAX_IMAGE_CHARS - 30) })!;
    expect(b.items).toHaveLength(n);
    expect(applyWbOp(b, { op: "add", item: image("over", WB_MAX_IMAGE_CHARS - 30) })).toBeNull();
  });
  it("画像は png / jpeg / webp / gif の data URL だけ（SVG や外の URL は断る）", () => {
    const ok = (src: string) => WbOpSchema.safeParse({ op: "add", item: { ...image("a"), src } }).success;
    expect(ok("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(ok("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(ok("https://example.com/a.png")).toBe(false);
    expect(ok(`data:image/png;base64,${"A".repeat(WB_MAX_IMAGE_CHARS)}`)).toBe(false);
  });
});

// ───────── DB と WebSocket ─────────

async function sid(code: string) {
  const payload = code.length === 4 ? { code, password: ADMIN.password } : { code, birthDate: TEST_BIRTH_YMD };
  const res = await app.inject({ method: "POST", url: "/api/auth/login", payload });
  if (res.statusCode !== 200) throw new Error(res.body);
  return res.cookies.find((c) => c.name === "sid")!.value;
}

/** WebSocket の接続（届いたメッセージをためて、待てるようにする） */
async function connect(code: string) {
  const s = await sid(code);
  const ws: WebSocket = await app.injectWS("/api/ws", { headers: { cookie: `sid=${s}` } });
  const inbox: ServerMsg[] = [];
  const waiters: { pred: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void }[] = [];
  ws.on("message", (data) => {
    const m = JSON.parse(data.toString()) as ServerMsg;
    const w = waiters.findIndex((x) => x.pred(m));
    if (w >= 0) waiters.splice(w, 1)[0].resolve(m);
    else inbox.push(m);
  });
  return {
    ws,
    inbox,
    send: (m: ClientMsg) => ws.send(JSON.stringify(m)),
    next<T extends ServerMsg["t"]>(t: T, pred: (m: Extract<ServerMsg, { t: T }>) => boolean = () => true, ms = 2000): Promise<Extract<ServerMsg, { t: T }>> {
      const match = (m: ServerMsg) => m.t === t && pred(m as Extract<ServerMsg, { t: T }>);
      const i = inbox.findIndex(match);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0] as Extract<ServerMsg, { t: T }>);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${t} が届きません`)), ms);
        waiters.push({ pred: match, resolve: (m) => (clearTimeout(timer), resolve(m as Extract<ServerMsg, { t: T }>)) });
      });
    },
    /** しばらく待って、その間に t が届かないこと */
    async none(t: ServerMsg["t"], ms = 150) {
      await new Promise((r) => setTimeout(r, ms));
      return !inbox.some((m) => m.t === t);
    },
    close: () => ws.terminate(),
  };
}

let ids: Record<string, string>;
const open: { close: () => void }[] = [];

beforeEach(async () => {
  for (const c of open.splice(0)) c.close();
  await app.hub.stop();
  clock.set(new Date(START.getTime() - 3 * MIN));
  const base = await resetData(db);
  const s2 = await db.user.create({
    data: { role: "STUDENT", loginCode: "202", familyName: "生徒", givenName: "二", familyNameKana: "せいと", givenNameKana: "に", birthDate: TEST_BIRTH, student: { create: {} } },
  });
  const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
  const lesson = await db.lesson.create({
    data: { startAt: START, endAt: END, studentId: base.student.id, subjectId: math.id, teacherId: base.teacher.id, status: "CONFIRMED" },
  });
  ids = { s1: base.student.id, s2: s2.id, t1: base.teacher.id, lesson: lesson.id };
});

const track = async (code: string) => {
  const c = await connect(code);
  open.push(c);
  return c;
};

describe("自習室の地図", () => {
  it("入口から、どの部屋・扉にも歩いて行ける（壁や家具をよける）", () => {
    expect(blocked(SPAWN.x, SPAWN.y)).toBe(false);
    for (const z of ZONES) {
      const p = findPath(SPAWN.x, SPAWN.y, z.x + z.w / 2, z.y + z.h / 2 + 30);
      expect(p.length, z.name).toBeGreaterThan(0);
      // 道の点どうしはまっすぐ歩ける
      let cur = SPAWN;
      for (const q of p) {
        expect(straightPath(cur.x, cur.y, q.x, q.y)).toBe(true);
        cur = q;
      }
    }
    for (let i = 0; i < 6; i++) {
      const r = doorRect(i);
      expect(blocked(r.x + r.w / 2, r.y + r.h / 2)).toBe(false);
      expect(findPath(SPAWN.x, SPAWN.y, r.x + r.w / 2, r.y + r.h / 2).length).toBeGreaterThan(0);
    }
    // 会議室の扉の前にも歩いて行ける（会議室フロアの中）
    for (let slot = 1; slot <= MEETING_ROOM_COUNT; slot++) {
      const r = meetingDoorRect(slot);
      const p = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      expect(blocked(p.x, p.y), `会議室${slot}`).toBe(false);
      expect(zoneAt(p.x, p.y)?.name).toBe("会議室フロア");
      const path = findPath(SPAWN.x, SPAWN.y, p.x, p.y);
      expect(path.length, `会議室${slot}`).toBeGreaterThan(0);
      expect(Math.hypot(path.at(-1)!.x - p.x, path.at(-1)!.y - p.y)).toBeLessThan(1);
    }
  });
});

describe("リフレクションのルーム", () => {
  it("前の授業が延びたとき: 次の生徒には「講師は前の授業が延びています」、講師には「次の生徒が待っています」。そろった時刻が開始", async () => {
    // 前の授業（17:30〜18:00）に講師がまだいる。今は 18:05
    const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
    const s2lesson = await db.lesson.create({
      data: { startAt: at("2026-12-15", "17:30"), endAt: START, studentId: ids.s2, subjectId: math.id, teacherId: ids.t1, status: "CONFIRMED" },
    });
    clock.set(at("2026-12-15", "17:50"));
    const t = await track("11");
    t.send({ t: "join", channel: `lesson:${s2lesson.id}` });
    await t.next("joined");
    clock.set(at("2026-12-15", "18:05"));

    const s = await track("201");
    s.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await s.next("joined");
    const f = await s.next("flow");
    expect(f.flow.teacherElsewhere?.startAt).toBe(at("2026-12-15", "17:30").toISOString());
    expect(f.flow.startedAt).toBeNull();
    const tf = await t.next("flow", (m) => m.flow.nextWaiting !== null);
    expect(tf.flow.nextWaiting).toMatchObject({ subjectName: "数学", startAt: START.toISOString() });

    // 入る前の画面にも出る
    const v = (await app.inject({ method: "GET", url: `/api/rooms/lessons/${ids.lesson}`, headers: { cookie: `sid=${await sid("201")}` } })).json() as LessonRoomView;
    expect(v.flow.teacherElsewhere).not.toBeNull();

    // 講師が 18:12 に移ってくる → 開始は 18:12
    clock.set(at("2026-12-15", "18:12"));
    t.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await t.next("joined", (m) => m.channel === `lesson:${ids.lesson}`);
    const started = await s.next("flow", (m) => !!m.flow.startedAt);
    expect(started.flow.startedAt).toBe(at("2026-12-15", "18:12").toISOString());
    expect(started.flow.teacherElsewhere).toBeNull();
  });

  it("入る前の画面: 担当の生徒・講師・管理者は見られる。ほかの生徒は 403", async () => {
    const get = async (code: string) =>
      app.inject({ method: "GET", url: `/api/rooms/lessons/${ids.lesson}`, headers: { cookie: `sid=${await sid(code)}` } });
    const r = await get("201");
    expect(r.statusCode).toBe(200);
    const v = r.json() as LessonRoomView;
    expect(v.state).toBe("open");
    expect(v.blockedReason).toBeNull();
    expect((await get("11")).statusCode).toBe(200);
    expect((await get(ADMIN.code)).statusCode).toBe(200);
    expect((await get("202")).statusCode).toBe(403);
  });

  it("開始5分前より前は入れない", async () => {
    clock.set(new Date(START.getTime() - 10 * MIN));
    const s = await track("201");
    s.send({ t: "join", channel: `lesson:${ids.lesson}` });
    const e = await s.next("error");
    expect(e.message).toContain("17:55");
  });

  it("担当でない生徒は入れない", async () => {
    const s = await track("202");
    s.send({ t: "join", channel: `lesson:${ids.lesson}` });
    expect((await s.next("error")).code).toBe("FORBIDDEN");
  });

  it("欠席の授業には入れない", async () => {
    await db.lesson.update({ where: { id: ids.lesson }, data: { status: "ABSENT" } });
    const s = await track("201");
    s.send({ t: "join", channel: `lesson:${ids.lesson}` });
    expect((await s.next("error")).message).toContain("欠席");
  });

  it("講師と生徒が入ると、お互いが見え、合図が届く。入退室を記録する", async () => {
    const t = await track("11");
    t.send({ t: "join", channel: `lesson:${ids.lesson}`, media: { mic: true, cam: true, screen: null } });
    const tj = await t.next("joined");
    expect(tj.peers).toEqual([]);
    expect(tj.lesson?.subjectName).toBe("数学");

    const s = await track("201");
    s.send({ t: "join", channel: `lesson:${ids.lesson}` });
    const sj = await s.next("joined");
    expect(sj.peers.map((p) => p.role)).toEqual(["TEACHER"]);
    const pj = await t.next("peer-join");
    expect(pj.peer.role).toBe("STUDENT");

    // 合図（SDP）を中継する
    t.send({ t: "signal", to: sj.self, data: { kind: "description", description: { type: "offer", sdp: "v=0" } } });
    const sig = await s.next("signal");
    expect(sig.from).toBe(tj.self);

    // 状況画面: 授業中
    const admin = await sid(ADMIN.code);
    const v = (await app.inject({ method: "GET", url: "/api/admin/rooms?date=2026-12-15", headers: { cookie: `sid=${admin}` } })).json() as AdminRoomsView;
    expect(v.rooms[0].inClass).toBe(true);
    expect(v.rooms[0].inside.map((p) => p.role).sort()).toEqual(["STUDENT", "TEACHER"]);

    // 生徒が予定の終了後に退室 → 記録に残り、延長の目安になる
    clock.set(new Date(END.getTime() + 7 * MIN));
    s.send({ t: "leave" });
    await t.next("peer-leave");
    const visits = await db.lessonRoomVisit.findMany({ where: { lessonId: ids.lesson }, orderBy: { enteredAt: "asc" } });
    expect(visits).toHaveLength(2);
    const v2 = (await app.inject({ method: "GET", url: "/api/admin/rooms?date=2026-12-15", headers: { cookie: `sid=${admin}` } })).json() as AdminRoomsView;
    expect(v2.rooms[0].studentLeftAfterEnd).toBe(new Date(END.getTime() + 7 * MIN).toISOString());
  });

  it("画面共有は講師だけ", async () => {
    const t = await track("11");
    t.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await t.next("joined");
    const s = await track("201");
    s.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await s.next("joined");
    await t.next("peer-join");

    s.send({ t: "media", media: { mic: true, cam: true, screen: "stream-1" } });
    expect((await s.next("error")).message).toContain("講師だけ");
    expect((await t.next("peer-update")).peer.media.screen).toBeNull();

    t.send({ t: "media", media: { mic: true, cam: true, screen: "stream-2" } });
    expect((await s.next("peer-update")).peer.media.screen).toBe("stream-2");
  });

  it("ホワイトボードとチャットを中継し、後から入った人にも今のボードを渡す", async () => {
    const t = await track("11");
    t.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await t.next("joined");
    const op: WbOp = { op: "add", item: { id: "x1", page: 0, kind: "text", x: 10, y: 10, text: "$x^2$", color: "#0f172a", size: 40 } };
    t.send({ t: "wb", op });
    t.send({ t: "chat", body: "こんにちは" });
    await t.next("chat");

    const s = await track("201");
    s.send({ t: "join", channel: `lesson:${ids.lesson}` });
    const j = await s.next("joined");
    expect(j.board?.items.map((i) => i.id)).toEqual(["x1"]);
    expect(j.chat?.map((m) => m.body)).toEqual(["こんにちは"]);

    s.send({ t: "wb", op: { op: "remove", ids: ["x1"] } });
    const got = await t.next("wb");
    expect(got.op).toEqual({ op: "remove", ids: ["x1"] });

    // 画像: 置く → 動かす（frame）が届く
    const img: WbOp = { op: "add", item: { id: "p1", page: 0, kind: "image", x: 0, y: 0, w: 200, h: 100, src: "data:image/png;base64,iVBORw0KGgo=" } };
    s.send({ t: "wb", op: img });
    expect((await t.next("wb")).op).toEqual(img);
    s.send({ t: "wb", op: { op: "frame", id: "p1", x: 30, y: 40, w: 400, h: 200 } });
    expect((await t.next("wb")).op).toEqual({ op: "frame", id: "p1", x: 30, y: 40, w: 400, h: 200 });
  });

  it("管理者が入ると、講師と生徒に管理者として見える", async () => {
    const t = await track("11");
    t.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await t.next("joined");
    const a = await track(ADMIN.code);
    a.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await a.next("joined");
    expect((await t.next("peer-join")).peer.role).toBe("ADMIN");
  });

  it("管理者権限を持つ講師: 自分の授業では講師、ほかの講師の授業では管理者（見守り）として入る", async () => {
    const t2 = await db.user.create({
      data: { role: "TEACHER", loginCode: "12", isAdmin: true, familyName: "講師", givenName: "二", familyNameKana: "こうし", givenNameKana: "に", birthDate: TEST_BIRTH },
    });
    const view = async (code: string, lessonId: string) =>
      (await app.inject({ method: "GET", url: `/api/rooms/lessons/${lessonId}`, headers: { cookie: `sid=${await sid(code)}` } })).json() as LessonRoomView;
    // ほかの講師（11）の授業
    expect((await view("12", ids.lesson)).myRole).toBe("ADMIN");
    expect((await view("11", ids.lesson)).myRole).toBe("TEACHER");
    const t = await track("11");
    t.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await t.next("joined");
    const a = await track("12");
    a.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await a.next("joined");
    const peer = (await t.next("peer-join")).peer;
    expect(peer).toMatchObject({ role: "ADMIN", name: "講師 二" });
    // 見守りの入室は管理者として記録（勤怠・講師の在室に数えない）
    const visits = await db.lessonRoomVisit.findMany({ where: { lessonId: ids.lesson, userId: t2.id } });
    expect(visits.map((v) => v.role)).toEqual(["ADMIN"]);

    // 自分の授業では講師
    const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
    const own = await db.lesson.create({ data: { startAt: START, endAt: END, studentId: ids.s2, subjectId: math.id, teacherId: t2.id, status: "CONFIRMED" } });
    expect((await view("12", own.id)).myRole).toBe("TEACHER");
    a.send({ t: "join", channel: `lesson:${own.id}` });
    await a.next("joined", (m) => m.channel === `lesson:${own.id}`);
    const v2 = await db.lessonRoomVisit.findMany({ where: { lessonId: own.id, userId: t2.id } });
    expect(v2.map((v) => v.role)).toEqual(["TEACHER"]);

    // 管理者権限のない講師は、ほかの講師の授業には入れない
    await db.user.update({ where: { id: t2.id }, data: { isAdmin: false } });
    const r = await app.inject({ method: "GET", url: `/api/rooms/lessons/${ids.lesson}`, headers: { cookie: `sid=${await sid("12")}` } });
    expect(r.statusCode).toBe(403);
  });

  it("同じ人が別の画面で入ると、前の画面は出される", async () => {
    const t1 = await track("11");
    t1.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await t1.next("joined");
    const t2 = await track("11");
    t2.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await t2.next("joined");
    expect((await t1.next("closed")).reason).toContain("別の画面");
    expect(app.hub.insideOf(ids.lesson)).toHaveLength(1);
  });

  it("ほかのルームの人には合図を送れない", async () => {
    const other = await db.lesson.create({
      data: { startAt: START, endAt: END, studentId: ids.s2, subjectId: (await db.subject.findFirstOrThrow()).id, teacherId: ids.t1, status: "CONFIRMED" },
    });
    const s1 = await track("201");
    s1.send({ t: "join", channel: `lesson:${ids.lesson}` });
    await s1.next("joined");
    const s2 = await track("202");
    s2.send({ t: "join", channel: `lesson:${other.id}` });
    const j2 = await s2.next("joined");
    s1.send({ t: "signal", to: j2.self, data: { kind: "candidate", candidate: null } });
    expect(await s2.none("signal")).toBe(true);
  });

  it("ログインしていない接続は断る", async () => {
    let resolve: (m: ServerMsg) => void = () => {};
    const got = new Promise<ServerMsg>((r) => (resolve = r));
    const ws = await app.injectWS("/api/ws", {}, { onInit: (w) => w.once("message", (d) => resolve(JSON.parse(d.toString()))) });
    expect(await got).toMatchObject({ t: "error", code: "UNAUTHORIZED" });
    ws.terminate();
  });
});

describe("自習室", () => {
  it("閉まっている時間は入れない（管理者は入れる）", async () => {
    clock.set(at("2026-12-15", "10:00"));
    const s = await track("201");
    s.send({ t: "join", channel: "study" });
    expect((await s.next("error")).message).toContain("閉まっています");
    const a = await track(ADMIN.code);
    a.send({ t: "join", channel: "study" });
    expect((await a.next("joined")).channel).toBe("study");
  });

  it("近づくと同じグループになり、合図が届く。離れると届かない", async () => {
    clock.set(at("2026-12-15", "16:00"));
    const a = await track("201");
    a.send({ t: "join", channel: "study" });
    const aj = await a.next("joined");
    const b = await track("202");
    b.send({ t: "join", channel: "study" });
    const bj = await b.next("joined");

    a.send({ t: "move", x: 300, y: 650 });
    b.send({ t: "move", x: 400, y: 650 });
    // 「もくもくエリア」（話さない）の中なのでグループにならない
    await new Promise((r) => setTimeout(r, 100));
    a.send({ t: "move", x: 760, y: 620 });
    b.send({ t: "move", x: 820, y: 620 });
    const g = await a.next("groups", (m) => m.groups.length === 1);
    expect(g.groups[0].sort()).toEqual([aj.self, bj.self].sort());
    a.send({ t: "signal", to: bj.self, data: { kind: "candidate", candidate: null } });
    expect((await b.next("signal")).from).toBe(aj.self);

    b.send({ t: "move", x: 1500, y: 900 });
    await a.next("groups", (m) => m.groups.length === 0);
    a.send({ t: "signal", to: bj.self, data: { kind: "candidate", candidate: null } });
    expect(await b.none("signal")).toBe(true);
  });

  it("入る前の画面に、開く時間と今日のルームの扉が出る", async () => {
    clock.set(new Date(START.getTime() - 3 * MIN));
    const v = (await app.inject({ method: "GET", url: "/api/study", headers: { cookie: `sid=${await sid("201")}` } })).json() as StudySpaceView;
    expect(v.open).toBe(true);
    expect(v.doors).toHaveLength(1);
    expect(v.doors[0].lessonId).toBe(ids.lesson);
    expect(v.hours).toHaveLength(7);
  });

  it("管理者は開く時間と話せる人数を変えられる", async () => {
    const admin = await sid(ADMIN.code);
    const cur = (await app.inject({ method: "GET", url: "/api/admin/space-settings", headers: { cookie: `sid=${admin}` } })).json();
    const bad = await app.inject({
      method: "PUT",
      url: "/api/admin/space-settings",
      headers: { cookie: `sid=${admin}` },
      payload: { ...cur, studyRoomHours: [{ weekday: 1, open: "22:00", close: "15:00" }] },
    });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({
      method: "PUT",
      url: "/api/admin/space-settings",
      headers: { cookie: `sid=${admin}` },
      payload: { ...cur, studyRoomHours: [{ weekday: 2, open: "16:00", close: "21:00" }], studyRoomMaxTalkers: 4 },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().studyRoomHours).toEqual([{ weekday: 2, open: "16:00", close: "21:00" }]);
    const st = await app.inject({ method: "PUT", url: "/api/admin/space-settings", headers: { cookie: `sid=${await sid("201")}` }, payload: cur });
    expect(st.statusCode).toBe(403);
  });

  it("アバター: 保存していなければ人ごとに決まったおまかせ。見た目を保存できる。決まった値しか選べない", async () => {
    const c = `sid=${await sid("201")}`;
    const before = (await app.inject({ method: "GET", url: "/api/me/avatar", headers: { cookie: c } })).json();
    const again = (await app.inject({ method: "GET", url: "/api/me/avatar", headers: { cookie: c } })).json();
    expect(again).toEqual(before);
    expect(HAIR_STYLE_IDS).toContain(before.hair);
    const look = { color: "#5cc28a", skin: 2, hair: "twintails", hairColor: "#e89ab5", outfit: "uniform", bottom: "plaidSkirt", accessory: "catEars", nickname: "はな" };
    const r = await app.inject({ method: "PUT", url: "/api/me/avatar", headers: { cookie: c }, payload: look });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ...look, defaultName: "山田 花子" });
    const bad = await app.inject({ method: "PUT", url: "/api/me/avatar", headers: { cookie: c }, payload: { ...look, hair: "rainbow" } });
    expect(bad.statusCode).toBe(400);
  });
});

describe("自習室の会議室", () => {
  const OPEN = () => at("2026-12-15", "16:00");
  const create = async (code: string, name = "", slot?: number) =>
    app.inject({ method: "POST", url: "/api/study/meetings", headers: { cookie: `sid=${await sid(code)}` }, payload: { name, slot } });

  it("会議室は地図の上の場所（会議室A〜F）。使っている会議室は使い始められず、6室とも使っていれば作れない", async () => {
    clock.set(OPEN());
    const c = (await create("201", "", 3)).json();
    expect(c).toMatchObject({ slot: 3, roomLabel: "会議室C" });
    const dup = await create("202", "", 3);
    expect(dup.statusCode).toBe(409);
    expect(dup.json().message).toContain("会議室Cはもう使われています");
    expect((await create("202", "", 7)).statusCode).toBe(400);
    // 番号を省くと、空いている最初の会議室
    expect((await create("202")).json().slot).toBe(1);
    for (const n of [2, 4, 5, 6]) expect((await create("202", "", n)).statusCode).toBe(200);
    const full = await create("202");
    expect(full.statusCode).toBe(409);
    expect(app.hub.meetings().map((m) => m.slot)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("自習室が開いている間はだれでも作れる。閉まっている時間は作れない（管理者は作れる）", async () => {
    clock.set(at("2026-12-15", "10:00"));
    expect((await create("201")).statusCode).toBe(409);
    expect((await create(ADMIN.code, "準備")).statusCode).toBe(200);
    clock.set(OPEN());
    const r = await create("201");
    expect(r.statusCode).toBe(200);
    expect(r.json().name).toContain("の会議室");
    const v = (await app.inject({ method: "GET", url: "/api/study", headers: { cookie: `sid=${await sid("202")}` } })).json() as StudySpaceView;
    expect(v.meetings).toHaveLength(2);
    expect(v.meetingMinutes).toBe(30);
    expect(v.meetingMaxPeople).toBe(3);
  });

  it("3人まで入れる。合図・ホワイトボードが届き、だれでも画面共有ができる", async () => {
    clock.set(OPEN());
    const m = (await create("201", "英語の音読")).json() as { id: string };
    const ch = `meeting:${m.id}` as const;
    const a = await track("201");
    a.send({ t: "join", channel: ch, media: { mic: true, cam: true, screen: null } });
    const aj = await a.next("joined");
    expect(aj.meeting).toMatchObject({ name: "英語の音読", maxPeople: 3, minutes: 30 });
    expect(aj.meeting!.myEndsAt).toBe(new Date(OPEN().getTime() + 30 * MIN).toISOString());
    const b = await track("202");
    b.send({ t: "join", channel: ch });
    const bj = await b.next("joined");
    expect(bj.peers.map((p) => p.id)).toEqual([aj.self]);
    a.send({ t: "signal", to: bj.self, data: { kind: "candidate", candidate: null } });
    expect((await b.next("signal")).from).toBe(aj.self);
    // 生徒でも画面共有ができる
    a.send({ t: "media", media: { mic: true, cam: true, screen: "screen-1" } });
    expect((await b.next("peer-update")).peer.media.screen).toBe("screen-1");
    b.send({ t: "wb", op: { op: "remove", ids: ["x1"] } });
    await a.next("wb");

    const t = await track("11");
    t.send({ t: "join", channel: ch });
    await t.next("joined");
    // 4人目は入れない
    const ad = await track(ADMIN.code);
    ad.send({ t: "join", channel: ch });
    expect((await ad.next("error")).message).toContain("満員");
    const view = (await app.inject({ method: "GET", url: `/api/study/meetings/${m.id}`, headers: { cookie: `sid=${await sid(ADMIN.code)}` } })).json();
    expect(view.blockedReason).toContain("満員");
    expect(view.people).toHaveLength(3);
  });

  it("1人1回30分まで。時間になると出され、同じ会議室には入り直せない（ほかの人はそのまま）", async () => {
    clock.set(OPEN());
    const m = (await create("201")).json() as { id: string };
    const ch = `meeting:${m.id}` as const;
    const a = await track("201");
    a.send({ t: "join", channel: ch });
    await a.next("joined");
    clock.set(new Date(OPEN().getTime() + 10 * MIN));
    const b = await track("202");
    b.send({ t: "join", channel: ch });
    await b.next("joined");
    // 入り直しても、最初に入った時刻から数える
    a.send({ t: "leave" });
    await b.next("peer-leave");
    a.send({ t: "join", channel: ch });
    expect((await a.next("joined")).meeting!.myEndsAt).toBe(new Date(OPEN().getTime() + 30 * MIN).toISOString());

    clock.set(new Date(OPEN().getTime() + 30 * MIN));
    await app.hub.tick();
    expect((await a.next("closed")).reason).toContain("利用時間");
    await b.next("peer-leave");
    a.send({ t: "join", channel: ch });
    expect((await a.next("error")).message).toContain("使い切りました");
    expect(app.hub.meetings()[0].people).toHaveLength(1);
  });

  it("だれもいなくなって2分たつと片付ける", async () => {
    clock.set(OPEN());
    const m = (await create("201")).json() as { id: string };
    const a = await track("201");
    a.send({ t: "join", channel: `meeting:${m.id}` });
    await a.next("joined");
    a.send({ t: "leave" });
    await new Promise((r) => setTimeout(r, 50));
    clock.set(new Date(OPEN().getTime() + 1 * MIN));
    await app.hub.tick();
    expect(app.hub.meetings()).toHaveLength(1);
    clock.set(new Date(OPEN().getTime() + 2 * MIN));
    await app.hub.tick();
    expect(app.hub.meetings()).toHaveLength(0);
    a.send({ t: "join", channel: `meeting:${m.id}` });
    expect((await a.next("error")).message).toContain("もうありません");
    const view = await app.inject({ method: "GET", url: `/api/study/meetings/${m.id}`, headers: { cookie: `sid=${await sid("201")}` } });
    expect(view.statusCode).toBe(404);
  });
});

describe("外部サービス（中継の量）", () => {
  it("画面が送った中継の量を場所ごとに足す。見られるのは管理者権限を持つ講師以上", async () => {
    clock.set(at("2026-12-15", "16:00"));
    const m = (await app.inject({ method: "POST", url: "/api/study/meetings", headers: { cookie: `sid=${await sid("201")}` }, payload: {} })).json() as { id: string };
    const a = await track("201");
    a.send({ t: "join", channel: `meeting:${m.id}` });
    await a.next("joined");
    a.send({ t: "relay", seconds: 30, bytes: 1_000_000 });
    a.send({ t: "relay", seconds: 30, bytes: 2_000_000 });
    const s = await track("202");
    s.send({ t: "join", channel: "study" });
    await s.next("joined");
    s.send({ t: "relay", seconds: 60, bytes: 500_000 });
    // 入っていない接続の報告は数えない
    const x = await track("11");
    x.send({ t: "relay", seconds: 60, bytes: 9_000_000 });
    for (let i = 0; i < 40; i++) {
      const rows = await db.relayUsage.findMany();
      if (rows.reduce((n, r) => n + r.seconds, 0) >= 120) break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const v = (await app.inject({ method: "GET", url: "/api/admin/external", headers: { cookie: `sid=${await sid(ADMIN.code)}` } })).json();
    expect(v.month).toBe("2026-12");
    expect(v.turn.configured).toBe(false);
    expect(v.turn.bytes).toBe(3_500_000);
    expect(v.turn.minutes).toBe(2);
    const by = Object.fromEntries(v.turn.places.map((p: { place: string; minutes: number; bytes: number }) => [p.place, p]));
    expect(by.meeting).toMatchObject({ minutes: 1, bytes: 3_000_000 });
    expect(by.study).toMatchObject({ minutes: 1, bytes: 500_000 });
    expect(by.lesson).toMatchObject({ minutes: 0, bytes: 0 });
    expect(v.daily).toMatchObject({ configured: false, minutes: 0, freeMinutes: 10_000 });
    expect(v.attachments).toMatchObject({ enabled: false, freeGB: 10, storedBytes: 0, month: { files: 0, bytes: 0 } });
    // 前の月は 0
    const prev = (await app.inject({ method: "GET", url: "/api/admin/external?month=2026-11", headers: { cookie: `sid=${await sid(ADMIN.code)}` } })).json();
    expect(prev.turn.bytes).toBe(0);

    // 生徒・管理者権限の無い講師は見られない。管理者権限を持つ講師は見られる
    expect((await app.inject({ method: "GET", url: "/api/admin/external", headers: { cookie: `sid=${await sid("201")}` } })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/api/admin/external", headers: { cookie: `sid=${await sid("11")}` } })).statusCode).toBe(403);
    await db.user.update({ where: { id: ids.t1 }, data: { isAdmin: true } });
    expect((await app.inject({ method: "GET", url: "/api/admin/external", headers: { cookie: `sid=${await sid("11")}` } })).statusCode).toBe(200);
  });
});

describe("外部サービス（添付の画像・PDF）", () => {
  it("いま置いている画像・PDF の数と量、その月に置いた数を出す（消したものは数えない）", async () => {
    clock.set(at("2026-12-15", "16:00"));
    const mk = (fileName: string, contentType: string, size: number, createdAt: Date, deletedAt: Date | null = null) =>
      db.attachment.create({ data: { storageKey: `k-${fileName}`, fileName, contentType, size, createdAt, deletedAt, uploaderId: ids.s1 } });
    await mk("a.png", "image/png", 1000, at("2026-12-10", "10:00"));
    await mk("b.jpg", "image/jpeg", 2000, at("2026-11-30", "10:00"));
    await mk("c.pdf", "application/pdf", 5000, at("2026-12-11", "10:00"));
    await mk("d.pdf", "application/pdf", 7000, at("2026-12-01", "10:00"), at("2026-12-12", "10:00"));
    const v = (await app.inject({ method: "GET", url: "/api/admin/external", headers: { cookie: `sid=${await sid(ADMIN.code)}` } })).json();
    expect(v.attachments.storedBytes).toBe(8000);
    expect(v.attachments.kinds).toEqual([
      { kind: "image", label: "画像", files: 2, bytes: 3000 },
      { kind: "pdf", label: "PDF", files: 1, bytes: 5000 },
    ]);
    expect(v.attachments.month).toEqual({ files: 3, bytes: 13000 });
    const nov = (await app.inject({ method: "GET", url: "/api/admin/external?month=2026-11", headers: { cookie: `sid=${await sid(ADMIN.code)}` } })).json();
    expect(nov.attachments.month).toEqual({ files: 1, bytes: 2000 });
  });
});
