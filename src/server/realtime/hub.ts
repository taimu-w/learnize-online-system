/**
 * リアルタイムの中継（WebSocket）。1つの接続は、1度に1つの場所（ルームか自習室）に入る。
 * サーバーは1台（Render の Web サービス1つ）なので、誰がどこにいるかはメモリに持つ。
 * 映像・音声は通らない（P2P）。合図は「同じ場所で、送ってよい相手」にだけ中継する
 */
import { randomUUID } from "node:crypto";
import type { Db } from "../db.js";
import type { Clock } from "../clock.js";
import type { User } from "../../generated/prisma/client.js";
import type { ChannelKey, ClientMsg, LessonFlow, MediaState, PeerInfo, ServerMsg } from "../../shared/realtime-types.js";
import type { Role } from "../../shared/roles.js";
import { LessonRoom } from "./lesson-room.js";
import { StudyRoom } from "./study-room.js";
import { MeetingRoom } from "./meeting-room.js";
import { MEETING_ROOM_COUNT, meetingRoomLabel } from "../../shared/study-map.js";
import { getSpaceSettings } from "../space/settings.js";
import { studyRoomStatus } from "../space/hours.js";
import { canAdmin } from "../../shared/roles.js";
import { recordRelayUsage } from "../rtc/relay-usage.js";
import type { RelayPlace } from "../../shared/realtime-types.js";
import type { MeetingRoomView, MeetingSummary } from "../../shared/room-types.js";
import { AppError } from "../errors.js";
import { checkLessonRoomAccess, RoomError } from "../rooms/service.js";
import { personName } from "../../shared/names.js";

export interface Client {
  id: string;
  /** ログインしている人 */
  account: Pick<User, "id" | "role" | "isAdmin" | "familyName" | "givenName">;
  /** 今いる場所での立場（授業のルームでは、自分の授業でない管理者は ADMIN＝見守り）。入るたびに決め直す */
  user: Pick<User, "id" | "role" | "isAdmin" | "familyName" | "givenName">;
  name: string;
  media: MediaState;
  space: Space | null;
  send(msg: ServerMsg): void;
  /** 接続を切る */
  close(): void;
  /** 1秒あたりのメッセージ数の制限（多すぎるものは捨てる） */
  bucket: { tokens: number; at: number };
}

/** ルームと自習室に共通の形 */
export interface Space {
  key: ChannelKey;
  clients: Map<string, Client>;
  remove(c: Client, now: Date): Promise<void>;
  handle(c: Client, msg: ClientMsg, now: Date): Promise<void>;
  /** 合図を from から to に送ってよいか */
  canSignal(from: Client, to: Client): boolean;
  peerInfo(c: Client): PeerInfo;
  /** 1分ごとの見回り。片付けてよければ true */
  tick(now: Date): Promise<boolean>;
}

export const noMedia = (): MediaState => ({ mic: false, cam: false, screen: null });

const RATE_PER_SEC = 80;
const RATE_BURST = 200;
/** 自習室の会議室を同時にいくつまで作れるか（使いすぎを防ぐ） */
/** 同時に作れる会議室の数（地図の上の会議室の数） */
export const MAX_MEETINGS = MEETING_ROOM_COUNT;
export const MEETING_NAME_MAX = 30;

/** 会議室を作れない・見つからないとき */
export class MeetingError extends AppError {
  constructor(status: number, message: string) {
    super(message, status, "MEETING");
  }
}

/** 場所（ChannelKey）から、中継の量を数える場所 */
export function relayPlaceOf(key: ChannelKey): RelayPlace {
  if (key === "study") return "study";
  return key.startsWith("meeting:") ? "meeting" : "lesson";
}

export class Hub {
  readonly spaces = new Map<ChannelKey, Space>();
  private timer: NodeJS.Timeout | null = null;
  /** 接続ごとにメッセージを順に処理する（入室の確認が終わる前に次を処理しないため） */
  private queues = new WeakMap<Client, Promise<void>>();

  constructor(
    readonly db: Db,
    readonly clock: Clock,
    readonly turnConfigured: boolean,
    private log: (msg: string, err?: unknown) => void = () => {},
  ) {}

  createClient(user: Client["account"], send: (msg: ServerMsg) => void, close: () => void): Client {
    return {
      id: randomUUID().slice(0, 12),
      account: user,
      user,
      name: personName(user as { familyName: string; givenName: string; role: Role }),
      media: noMedia(),
      space: null,
      send,
      close,
      bucket: { tokens: RATE_BURST, at: Date.now() },
    };
  }

  /** 届いたメッセージ（形は確認済み）を順に処理する */
  receive(c: Client, msg: ClientMsg) {
    // 量の制限
    const nowMs = Date.now();
    c.bucket.tokens = Math.min(RATE_BURST, c.bucket.tokens + ((nowMs - c.bucket.at) / 1000) * RATE_PER_SEC);
    c.bucket.at = nowMs;
    if (c.bucket.tokens < 1) return;
    c.bucket.tokens -= 1;

    const prev = this.queues.get(c) ?? Promise.resolve();
    const next = prev
      .then(() => this.process(c, msg))
      .catch((e) => {
        this.log("リアルタイムのメッセージの処理に失敗しました", e);
        c.send({ t: "error", code: "INTERNAL", message: "処理に失敗しました" });
      });
    this.queues.set(c, next);
    return next;
  }

  private async process(c: Client, msg: ClientMsg) {
    const now = this.clock();
    switch (msg.t) {
      case "ping":
        c.send({ t: "pong" });
        return;
      case "join":
        await this.join(c, msg.channel, msg.media ?? noMedia(), now);
        return;
      case "leave":
        await this.leaveCurrent(c, now);
        return;
      case "relay": {
        // 中継の量の目安（無料枠の確認用）。入っている場所に数える
        if (!c.space) return;
        await recordRelayUsage(this.db, relayPlaceOf(c.space.key), msg.seconds, msg.bytes, now);
        return;
      }
      case "signal": {
        const s = c.space;
        if (!s) return;
        const to = s.clients.get(msg.to);
        if (!to || to === c || !s.canSignal(c, to)) return;
        to.send({ t: "signal", from: c.id, data: msg.data });
        return;
      }
      default:
        if (c.space) await c.space.handle(c, msg, now);
    }
  }

  private async leaveCurrent(c: Client, now: Date) {
    const s = c.space;
    if (!s) return;
    c.space = null;
    await s.remove(c, now);
  }

  private async join(c: Client, key: ChannelKey, media: MediaState, now: Date) {
    await this.leaveCurrent(c, now);
    c.media = { ...media, screen: null };
    c.user = c.account;
    try {
      if (key === "study") {
        let s = this.spaces.get("study") as StudyRoom | undefined;
        if (!s) {
          s = new StudyRoom(this);
          this.spaces.set("study", s);
        }
        await s.add(c, now);
        return;
      }
      if (key.startsWith("meeting:")) {
        const m = this.spaces.get(key);
        if (!(m instanceof MeetingRoom)) {
          c.send({ t: "error", code: "NOT_OPEN", message: "この会議室はもうありません（だれもいなくなったため片付けました）" });
          return;
        }
        await m.add(c, now);
        return;
      }
      const lessonId = key.slice("lesson:".length);
      const { info, lesson, role } = await checkLessonRoomAccess(this.db, c.account, lessonId, now);
      c.user = { ...c.account, role };
      let s = this.spaces.get(key) as LessonRoom | undefined;
      if (!s) {
        s = new LessonRoom(this, info, lesson.teacherId);
        // 先に登録する（同時に入ってきた人が別のルームを作らないように）
        this.spaces.set(key, s);
        await s.init(now);
      }
      await s.add(c, now);
    } catch (e) {
      if (e instanceof RoomError) {
        c.send({ t: "error", code: e.status === 403 ? "FORBIDDEN" : "NOT_OPEN", message: e.message });
        return;
      }
      throw e;
    }
  }

  /** 接続が切れたとき */
  async disconnect(c: Client) {
    const prev = this.queues.get(c) ?? Promise.resolve();
    await prev.catch(() => {});
    await this.leaveCurrent(c, this.clock());
  }

  /** ルームに今入っている人（管理者の状況画面・入る前の画面に出す） */
  insideOf = (lessonId: string) => {
    const s = this.spaces.get(`lesson:${lessonId}`);
    return s ? [...s.clients.values()].map((c) => ({ name: c.name, role: c.user.role })) : [];
  };

  private lessonRooms(): LessonRoom[] {
    return [...this.spaces.values()].filter((s): s is LessonRoom => s instanceof LessonRoom);
  }

  /** 講師がいるルーム（いなければ null） */
  private teacherRoom(teacherId: string): LessonRoom | null {
    return this.lessonRooms().find((r) => r.teacherId === teacherId && r.hasUser(teacherId)) ?? null;
  }

  /** このルームから見た、同じ講師のほかのルームの様子 */
  flowFor(lessonId: string, teacherId: string, startAt: string): LessonFlow {
    const here = this.teacherRoom(teacherId);
    const elsewhere = here && here.info.lessonId !== lessonId ? here : null;
    const waiting = this.lessonRooms()
      .filter((r) => r.teacherId === teacherId && r.info.lessonId !== lessonId && r.info.startAt > startAt && r.hasRole("STUDENT") && !r.hasUser(teacherId))
      .sort((a, b) => a.info.startAt.localeCompare(b.info.startAt))[0];
    return {
      teacherElsewhere: elsewhere ? { startAt: elsewhere.info.startAt, endAt: elsewhere.info.endAt } : null,
      nextWaiting: waiting ? { startAt: waiting.info.startAt, studentName: waiting.info.studentName, subjectName: waiting.info.subjectName } : null,
    };
  }

  /** 講師のルームの出入りがあったら、その講師のルームすべてに様子を知らせる（変わったときだけ） */
  refreshFlow(teacherId: string) {
    for (const r of this.lessonRooms()) if (r.teacherId === teacherId) r.pushFlow();
  }

  private meetingRooms(): MeetingRoom[] {
    return [...this.spaces.values()].filter((s): s is MeetingRoom => s instanceof MeetingRoom).sort((a, b) => a.slot - b.slot);
  }

  /** 自習室の会議室の一覧 */
  meetings(): MeetingSummary[] {
    return this.meetingRooms().map((m) => m.summary());
  }

  /**
   * 会議室を使い始める（自習室が開いている間。管理者は時間外でも）。
   * slot は地図の上の会議室の番号（1から）。省くと空いている会議室のうち最初のもの
   */
  async createMeeting(user: Client["account"], name: string, now: Date, slot?: number): Promise<MeetingSummary> {
    const settings = await getSpaceSettings(this.db);
    if (!studyRoomStatus(settings.studyRoomHours, now).open && !canAdmin(user)) throw new MeetingError(409, "自習室が閉まっている間は、会議室を使えません");
    const used = new Set(this.meetingRooms().map((m) => m.slot));
    if (slot !== undefined && used.has(slot)) throw new MeetingError(409, `${meetingRoomLabel(slot)}はもう使われています。入るか、ほかの会議室を使ってください`);
    const free = slot ?? Array.from({ length: MAX_MEETINGS }, (_, i) => i + 1).find((n) => !used.has(n));
    if (free === undefined) throw new MeetingError(409, `会議室は${MAX_MEETINGS}室とも使われています。空くまで待つか、使っている会議室に入ってください`);
    const creator = personName(user as { familyName: string; givenName: string; role: Role });
    const id = randomUUID().replace(/-/g, "").slice(0, 16);
    const title = name.trim().slice(0, MEETING_NAME_MAX) || `${creator}の会議室`;
    const m = new MeetingRoom(this, id, title, { id: user.id, name: creator }, now, settings.meetingRoomMinutes, settings.meetingRoomMaxPeople, free);
    this.spaces.set(m.key, m);
    return m.summary();
  }

  /** 会議室に入る前の画面の情報 */
  meetingView(user: Client["account"], id: string, now: Date): MeetingRoomView {
    const m = this.spaces.get(`meeting:${id}`);
    if (!(m instanceof MeetingRoom)) throw new MeetingError(404, "この会議室はもうありません（だれもいなくなったため片付けました）");
    return { ...m.summary(), minutes: m.minutes, blockedReason: m.blockedReason(user, now), myEndsAt: m.endsAtOf(user.id)?.toISOString() ?? null };
  }

  studyPeople() {
    const s = this.spaces.get("study");
    return s ? [...s.clients.values()].map((c) => ({ name: c.name, role: c.user.role })) : [];
  }

  /** 見回り（ルームの片付け、自習室を閉める）を1分ごとに */
  start(intervalMs = 30_000) {
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref?.();
  }

  async tick() {
    const now = this.clock();
    for (const [key, s] of this.spaces) {
      try {
        if (await s.tick(now)) this.spaces.delete(key);
      } catch (e) {
        this.log(`見回りに失敗しました（${key}）`, e);
      }
    }
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    const now = this.clock();
    for (const s of this.spaces.values()) {
      for (const c of [...s.clients.values()]) {
        c.space = null;
        await s.remove(c, now);
        c.close();
      }
    }
    this.spaces.clear();
  }
}
