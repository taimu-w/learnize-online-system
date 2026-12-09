/**
 * リフレクションのルーム（授業ごとに1つ）。担当の講師と生徒、管理者が入る。
 * ビデオ・音声（P2P）の合図、ホワイトボード、ルームのチャットを中継する。
 * ホワイトボードとチャットはメモリにだけ持ち、ルームを片付けると消える（保存しない、仕様）
 */
import { randomUUID } from "node:crypto";
import type { ClientMsg, LessonRoomInfo, PeerInfo, RoomChatMessage, ChannelKey } from "../../shared/realtime-types.js";
import { ROOM_CHAT_KEEP } from "../../shared/realtime-types.js";
import { applyWbOp, emptyBoard, type WbBoard } from "../../shared/whiteboard.js";
import type { Client, Hub, Space } from "./hub.js";
import { closeVisit, openVisit } from "../rooms/service.js";
import { getSpaceSettings } from "../space/settings.js";
import { roomWindow } from "../rooms/window.js";
import { actualStartOf } from "../attendance/room-times.js";
import { prevStudentLeftFor } from "../attendance/prev-lesson.js";
import { HOUR_MS } from "../../shared/time.js";

/** 誰もいないまま、これだけたったら片付ける（ルームが閉じていなくても。ボードとチャットは消える） */
const DISPOSE_EMPTY_MS = 3 * HOUR_MS;

export class LessonRoom implements Space {
  readonly key: ChannelKey;
  readonly clients = new Map<string, Client>();
  private visits = new Map<string, Promise<string>>();
  board: WbBoard = emptyBoard();
  chat: RoomChatMessage[] = [];
  private emptySince: Date | null = null;

  private lastFlow = "";
  /** 授業が始まった時刻（予定の開始以降で講師がいた時刻。前の授業が延びたときは、前の生徒の退室の1分後から。room-times.ts） */
  startedAt: Date | null = null;

  constructor(
    private hub: Hub,
    readonly info: LessonRoomInfo,
    readonly teacherId: string,
  ) {
    this.key = `lesson:${info.lessonId}`;
  }

  hasUser(userId: string) {
    for (const c of this.clients.values()) if (c.user.id === userId) return true;
    return false;
  }
  hasRole(role: Client["user"]["role"]) {
    for (const c of this.clients.values()) if (c.user.role === role) return true;
    return false;
  }

  /** ルームを作ったとき: 前の入退室の記録から、始まった時刻を読む（サーバーの再起動のあと） */
  async init(now: Date) {
    await this.updateStarted(now, false);
  }

  /** 入退室の記録から、始まった時刻を決める（勤怠と同じ決め方） */
  private async updateStarted(now: Date, push = true) {
    if (this.startedAt) return;
    const startAt = new Date(this.info.startAt);
    if (now < startAt) return;
    const visits = await this.hub.db.lessonRoomVisit.findMany({ where: { lessonId: this.info.lessonId } });
    if (!visits.some((v) => v.role === "TEACHER")) return;
    const prev = await prevStudentLeftFor(this.hub.db, { id: this.info.lessonId, teacherId: this.teacherId, startAt }, now);
    const s = actualStartOf({ startAt }, visits, now, prev);
    if (!s || this.startedAt) return;
    this.startedAt = s;
    if (!push) return;
    this.lastFlow = "";
    this.pushFlow();
  }

  /** 前後の授業の様子を、変わっていれば全員に（to を渡すとその人にだけ必ず）送る */
  pushFlow(to?: Client) {
    const flow = { ...this.hub.flowFor(this.info.lessonId, this.teacherId, this.info.startAt), startedAt: this.startedAt?.toISOString() ?? null };
    const json = JSON.stringify(flow);
    if (to) {
      to.send({ t: "flow", flow });
      return;
    }
    if (json === this.lastFlow) return;
    this.lastFlow = json;
    this.broadcast({ t: "flow", flow });
  }

  peerInfo(c: Client): PeerInfo {
    return { id: c.id, userId: c.user.id, name: c.name, role: c.user.role, media: c.media };
  }

  private broadcast(msg: Parameters<Client["send"]>[0], except?: Client) {
    for (const o of this.clients.values()) if (o !== except) o.send(msg);
  }

  async add(c: Client, now: Date) {
    // 同じ人が別の画面（別のタブ・入り直し）で入ったら、前の画面を出す
    for (const o of [...this.clients.values()]) {
      if (o.user.id === c.user.id) {
        o.space = null;
        await this.remove(o, now);
        o.send({ t: "closed", reason: "別の画面でこのルームに入りました" });
      }
    }
    c.space = this;
    this.clients.set(c.id, c);
    this.emptySince = null;
    const visit = openVisit(this.hub.db, this.info.lessonId, c.user, now);
    this.visits.set(c.id, visit);
    await visit;
    c.send({
      t: "joined",
      channel: this.key,
      self: c.id,
      peers: [...this.clients.values()].filter((o) => o !== c).map((o) => this.peerInfo(o)),
      board: this.board,
      chat: this.chat,
      lesson: this.info,
    });
    this.broadcast({ t: "peer-join", peer: this.peerInfo(c) }, c);
    this.pushFlow(c);
    this.hub.refreshFlow(this.teacherId);
    await this.updateStarted(now);
  }

  async remove(c: Client, now: Date) {
    if (!this.clients.delete(c.id)) return;
    if (this.clients.size === 0) this.emptySince = now;
    this.broadcast({ t: "peer-leave", id: c.id });
    this.hub.refreshFlow(this.teacherId);
    const visit = this.visits.get(c.id);
    this.visits.delete(c.id);
    if (visit) await closeVisit(this.hub.db, await visit, now);
  }

  canSignal(from: Client, to: Client) {
    return this.clients.has(from.id) && this.clients.has(to.id);
  }

  async handle(c: Client, msg: ClientMsg, now: Date) {
    switch (msg.t) {
      case "media": {
        // 画面共有は講師だけ（仕様）
        const screen = c.user.role === "TEACHER" ? msg.media.screen : null;
        if (msg.media.screen && c.user.role !== "TEACHER") {
          c.send({ t: "error", code: "FORBIDDEN", message: "画面共有は講師だけが使えます" });
        }
        c.media = { mic: msg.media.mic, cam: msg.media.cam, screen };
        this.broadcast({ t: "peer-update", peer: this.peerInfo(c) }, c);
        return;
      }
      case "chat": {
        const body = msg.body.trim();
        if (!body) return;
        const m: RoomChatMessage = { id: randomUUID().slice(0, 12), userId: c.user.id, name: c.name, role: c.user.role, body, at: now.toISOString() };
        this.chat.push(m);
        if (this.chat.length > ROOM_CHAT_KEEP) this.chat.splice(0, this.chat.length - ROOM_CHAT_KEEP);
        this.broadcast({ t: "chat", message: m });
        return;
      }
      case "wb": {
        const next = applyWbOp(this.board, msg.op);
        if (!next) {
          c.send({ t: "error", code: "WB_LIMIT", message: "ホワイトボードにこれ以上置けません（ページを消すか、新しいページを使ってください）" });
          return;
        }
        this.board = next;
        this.broadcast({ t: "wb", op: msg.op, from: c.id }, c);
        return;
      }
      case "wb-draft":
        // 画像は途中の形を送らない（データが大きいため。動かし終わったら frame で送る）
        if (msg.item?.kind === "image") return;
        this.broadcast({ t: "wb-draft", from: c.id, item: msg.item }, c);
        return;
      case "wb-goto":
        if (c.user.role === "STUDENT") return;
        if (msg.page >= this.board.pages) return;
        this.broadcast({ t: "wb-goto", page: msg.page, from: c.id }, c);
        return;
      case "react":
        this.broadcast({ t: "react", from: c.id, emoji: msg.emoji });
        return;
      default:
        return;
    }
  }

  async tick(now: Date) {
    await this.updateStarted(now);
    if (this.clients.size > 0 || !this.emptySince) return false;
    if (now.getTime() - this.emptySince.getTime() > DISPOSE_EMPTY_MS) return true;
    // ルームが閉じたら片付ける（ボードとチャットも消える）
    const settings = await getSpaceSettings(this.hub.db);
    const visits = await this.hub.db.lessonRoomVisit.findMany({ where: { lessonId: this.info.lessonId } });
    const w = roomWindow({ startAt: new Date(this.info.startAt), endAt: new Date(this.info.endAt) }, visits, settings, now);
    return w.state === "closed";
  }
}
