/**
 * 自習室の会議室（2026-12-09 ユーザーの指示）。自習室にいる人が作り、ほかの人も入れる。
 * リフレクションのルームとほぼ同じ: ビデオ・音声（P2P、つながらなければ TURN で中継）・画面共有（だれでも）・
 * ホワイトボード・チャット・リアクション。同時に入れるのは設定の人数まで（初期値3人）。
 * 1人が1回に使えるのは設定の分まで（初期値30分）。同じ会議室に入り直しても、最初に入った時刻から数える。
 * 会議室はメモリにだけあり、だれもいなくなってしばらくたつと片付ける（ボードとチャットは保存しない）
 */
import { randomUUID } from "node:crypto";
import type { ChannelKey, ClientMsg, MeetingRoomInfo, PeerInfo, RoomChatMessage } from "../../shared/realtime-types.js";
import { ROOM_CHAT_KEEP } from "../../shared/realtime-types.js";
import type { MeetingSummary } from "../../shared/room-types.js";
import { applyWbOp, emptyBoard, type WbBoard } from "../../shared/whiteboard.js";
import { canAdmin } from "../../shared/roles.js";
import { MINUTE_MS } from "../../shared/time.js";
import { meetingRoomLabel } from "../../shared/study-map.js";
import type { Client, Hub, Space } from "./hub.js";
import { getSpaceSettings } from "../space/settings.js";
import { studyRoomStatus } from "../space/hours.js";

/** 作ってから・だれもいなくなってから、これだけたったら片付ける */
export const MEETING_EMPTY_DISPOSE_MS = 2 * MINUTE_MS;

export class MeetingRoom implements Space {
  readonly key: ChannelKey;
  readonly clients = new Map<string, Client>();
  board: WbBoard = emptyBoard();
  chat: RoomChatMessage[] = [];
  /** 人（userId）ごとの、この会議室に最初に入った時刻（入り直しても変えない） */
  private firstJoined = new Map<string, Date>();
  private emptySince: Date;

  constructor(
    private hub: Hub,
    readonly id: string,
    readonly name: string,
    readonly createdBy: { id: string; name: string },
    readonly createdAt: Date,
    /** 作ったときの設定（途中で設定が変わっても、この会議室はこのまま） */
    readonly minutes: number,
    readonly maxPeople: number,
    /** 地図の上の会議室の番号（1から） */
    readonly slot: number,
  ) {
    this.key = `meeting:${id}`;
    this.emptySince = createdAt;
  }

  /** この人が使える終わりの時刻（まだ入っていなければ null） */
  endsAtOf(userId: string): Date | null {
    const f = this.firstJoined.get(userId);
    return f ? new Date(f.getTime() + this.minutes * MINUTE_MS) : null;
  }

  private hasUser(userId: string) {
    for (const c of this.clients.values()) if (c.user.id === userId) return true;
    return false;
  }

  /** 入れない理由（入れるなら null） */
  blockedReason(user: { id: string }, now: Date): string | null {
    const ends = this.endsAtOf(user.id);
    if (ends && now >= ends) return `この会議室で使える時間（${this.minutes}分）を使い切りました`;
    if (!this.hasUser(user.id) && this.clients.size >= this.maxPeople) return `この会議室は満員です（${this.maxPeople}人まで）`;
    return null;
  }

  summary(): MeetingSummary {
    return {
      id: this.id,
      slot: this.slot,
      roomLabel: meetingRoomLabel(this.slot),
      name: this.name,
      createdByName: this.createdBy.name,
      createdAt: this.createdAt.toISOString(),
      people: [...this.clients.values()].map((c) => ({ name: c.name, role: c.user.role })),
      maxPeople: this.maxPeople,
      full: this.clients.size >= this.maxPeople,
    };
  }

  private info(c: Client, now: Date): MeetingRoomInfo {
    return {
      id: this.id,
      name: this.name,
      createdByName: this.createdBy.name,
      maxPeople: this.maxPeople,
      minutes: this.minutes,
      myEndsAt: (this.endsAtOf(c.user.id) ?? now).toISOString(),
      serverNow: now.toISOString(),
    };
  }

  peerInfo(c: Client): PeerInfo {
    return { id: c.id, userId: c.user.id, name: c.name, role: c.user.role, media: c.media };
  }

  private broadcast(msg: Parameters<Client["send"]>[0], except?: Client) {
    for (const o of this.clients.values()) if (o !== except) o.send(msg);
  }

  async add(c: Client, now: Date) {
    const settings = await getSpaceSettings(this.hub.db);
    if (!studyRoomStatus(settings.studyRoomHours, now).open && !canAdmin(c.account)) {
      c.send({ t: "error", code: "NOT_OPEN", message: "自習室は今は閉まっています" });
      return;
    }
    const reason = this.blockedReason(c.user, now);
    if (reason) {
      c.send({ t: "error", code: "NOT_OPEN", message: reason });
      return;
    }
    // 同じ人が別の画面（別のタブ・入り直し）で入ったら、前の画面を出す
    for (const o of [...this.clients.values()]) {
      if (o.user.id === c.user.id) {
        o.space = null;
        await this.remove(o, now);
        o.send({ t: "closed", reason: "別の画面でこの会議室に入りました" });
      }
    }
    if (!this.firstJoined.has(c.user.id)) this.firstJoined.set(c.user.id, now);
    c.space = this;
    this.clients.set(c.id, c);
    c.send({
      t: "joined",
      channel: this.key,
      self: c.id,
      peers: [...this.clients.values()].filter((o) => o !== c).map((o) => this.peerInfo(o)),
      board: this.board,
      chat: this.chat,
      meeting: this.info(c, now),
    });
    this.broadcast({ t: "peer-join", peer: this.peerInfo(c) }, c);
  }

  async remove(c: Client, now: Date) {
    if (!this.clients.delete(c.id)) return;
    if (this.clients.size === 0) this.emptySince = now;
    this.broadcast({ t: "peer-leave", id: c.id });
  }

  canSignal(from: Client, to: Client) {
    return this.clients.has(from.id) && this.clients.has(to.id);
  }

  async handle(c: Client, msg: ClientMsg, now: Date) {
    switch (msg.t) {
      case "media":
        // 会議室は、だれでも画面共有できる
        c.media = { mic: msg.media.mic, cam: msg.media.cam, screen: msg.media.screen };
        this.broadcast({ t: "peer-update", peer: this.peerInfo(c) }, c);
        return;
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
        if (msg.item?.kind === "image") return;
        this.broadcast({ t: "wb-draft", from: c.id, item: msg.item }, c);
        return;
      case "wb-goto":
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

  /** 見回り: 時間になった人・自習室が閉まった後の人を出す。だれもいないまましばらくたったら片付ける */
  async tick(now: Date) {
    if (this.clients.size > 0) {
      const settings = await getSpaceSettings(this.hub.db);
      const open = studyRoomStatus(settings.studyRoomHours, now).open;
      for (const c of [...this.clients.values()]) {
        const ends = this.endsAtOf(c.user.id);
        let reason: string | null = null;
        if (ends && now >= ends) reason = `会議室の利用時間（${this.minutes}分）になりました。おつかれさまでした`;
        else if (!open && !canAdmin(c.account)) reason = "自習室が閉まる時間になりました。おつかれさまでした";
        if (!reason) continue;
        c.space = null;
        await this.remove(c, now);
        c.send({ t: "closed", reason });
      }
    }
    return this.clients.size === 0 && now.getTime() - this.emptySince.getTime() >= MEETING_EMPTY_DISPOSE_MS;
  }
}
