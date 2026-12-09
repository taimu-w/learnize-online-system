/**
 * 自習室（アバター空間）。アバターを動かし、近くの人と話せる（音声は P2P）。
 * 話せるグループはサーバーが決め（同時に話せるのは設定の人数まで）、同じグループの人どうしだけ合図を中継する。
 * 開いている時間は管理画面の設定（曜日ごと）。管理者は時間外でも入れる（準備・確認のため）
 */
import { canAdmin } from "../../shared/roles.js";
import type { ClientMsg, PeerInfo, ChannelKey, AvatarLook } from "../../shared/realtime-types.js";
import { blocked, clampToMap, SPAWN, TALK_RADIUS, zoneAt } from "../../shared/study-map.js";
import type { Client, Hub, Space } from "./hub.js";
import { computeTalkGroups, inSameGroup, sameGroups } from "../space/talk-groups.js";
import { getSpaceSettings } from "../space/settings.js";
import { studyRoomStatus } from "../space/hours.js";
import { avatarOf } from "../space/avatar.js";

interface Placement {
  x: number;
  y: number;
  quiet: boolean;
  status: string;
  avatar: AvatarLook;
  name: string;
}

const hhmm = (d: Date) => d.toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });

export class StudyRoom implements Space {
  readonly key: ChannelKey = "study";
  readonly clients = new Map<string, Client>();
  private places = new Map<string, Placement>();
  groups: string[][] = [];
  private maxTalkers = 3;

  constructor(private hub: Hub) {}

  peerInfo(c: Client): PeerInfo {
    const p = this.places.get(c.id);
    return {
      id: c.id,
      userId: c.user.id,
      name: p?.name ?? c.name,
      role: c.user.role,
      media: c.media,
      avatar: p?.avatar,
      x: p?.x,
      y: p?.y,
      quiet: p ? this.isQuiet(p) : false,
      status: p?.status ?? "",
    };
  }

  private isQuiet(p: Placement) {
    return p.quiet || !!zoneAt(p.x, p.y)?.silent;
  }

  private broadcast(msg: Parameters<Client["send"]>[0], except?: Client) {
    for (const o of this.clients.values()) if (o !== except) o.send(msg);
  }

  async add(c: Client, now: Date) {
    const settings = await getSpaceSettings(this.hub.db);
    this.maxTalkers = settings.studyRoomMaxTalkers;
    const status = studyRoomStatus(settings.studyRoomHours, now);
    if (!status.open && !canAdmin(c.account)) {
      const next = status.nextOpensAt ? `（次は ${status.nextOpensAt.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" })} から）` : "";
      c.send({ t: "error", code: "NOT_OPEN", message: `自習室は今は閉まっています${next}` });
      return;
    }
    // 同じ人の前の画面は出す（位置は引き継ぐ）
    let prev: Placement | undefined;
    for (const o of [...this.clients.values()]) {
      if (o.user.id === c.user.id) {
        prev = this.places.get(o.id);
        o.space = null;
        await this.remove(o, now);
        o.send({ t: "closed", reason: "別の画面で自習室に入りました" });
      }
    }
    const look = await avatarOf(this.hub.db, c.user);
    const pos = prev ? { x: prev.x, y: prev.y } : this.spawnPoint();
    this.places.set(c.id, { ...pos, quiet: prev?.quiet ?? false, status: prev?.status ?? "", avatar: { color: look.color, skin: look.skin, hair: look.hair, hairColor: look.hairColor, outfit: look.outfit, bottom: look.bottom, accessory: look.accessory }, name: look.nickname || look.defaultName });
    c.space = this;
    this.clients.set(c.id, c);
    this.recomputeGroups(true);
    c.send({
      t: "joined",
      channel: "study",
      self: c.id,
      peers: [...this.clients.values()].filter((o) => o !== c).map((o) => this.peerInfo(o)),
      groups: this.groups,
      closesAt: status.closesAt?.toISOString() ?? null,
      maxTalkers: this.maxTalkers,
    });
    // 自分の位置・見た目は peer-join で自分にも返す（画面はこれで自分を置く）
    this.broadcast({ t: "peer-join", peer: this.peerInfo(c) });
  }

  private spawnPoint() {
    for (let i = 0; i < 30; i++) {
      const x = SPAWN.x + (Math.random() - 0.5) * 160;
      const y = SPAWN.y + (Math.random() - 0.5) * 100;
      const p = clampToMap(x, y);
      if (!blocked(p.x, p.y)) return p;
    }
    return { ...SPAWN };
  }

  async remove(c: Client, _now: Date) {
    if (!this.clients.delete(c.id)) return;
    this.places.delete(c.id);
    this.broadcast({ t: "peer-leave", id: c.id });
    this.recomputeGroups();
  }

  canSignal(from: Client, to: Client) {
    return inSameGroup(this.groups, from.id, to.id);
  }

  /** グループを決め直し、変わったら全員に知らせる */
  private recomputeGroups(force = false) {
    const people = [...this.places.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y, quiet: this.isQuiet(p) }));
    const next = computeTalkGroups(people, this.groups, TALK_RADIUS, this.maxTalkers);
    if (force || !sameGroups(next, this.groups)) {
      this.groups = next;
      this.broadcast({ t: "groups", groups: next });
    }
  }

  async handle(c: Client, msg: ClientMsg, _now: Date) {
    const p = this.places.get(c.id);
    if (!p) return;
    switch (msg.t) {
      case "move": {
        const pos = clampToMap(msg.x, msg.y);
        const wasQuiet = this.isQuiet(p);
        p.x = Math.round(pos.x);
        p.y = Math.round(pos.y);
        this.broadcast({ t: "peer-move", id: c.id, x: p.x, y: p.y }, c);
        if (wasQuiet !== this.isQuiet(p)) this.broadcast({ t: "peer-update", peer: this.peerInfo(c) });
        this.recomputeGroups();
        return;
      }
      case "status":
        p.quiet = msg.quiet;
        p.status = msg.status.trim();
        this.broadcast({ t: "peer-update", peer: this.peerInfo(c) });
        this.recomputeGroups();
        return;
      case "media":
        // 自習室は画面共有なし
        c.media = { mic: msg.media.mic, cam: msg.media.cam, screen: null };
        this.broadcast({ t: "peer-update", peer: this.peerInfo(c) }, c);
        return;
      case "react":
        this.broadcast({ t: "react", from: c.id, emoji: msg.emoji });
        return;
      default:
        return;
    }
  }

  async tick(now: Date) {
    if (this.clients.size === 0) return true;
    const settings = await getSpaceSettings(this.hub.db);
    if (settings.studyRoomMaxTalkers !== this.maxTalkers) {
      this.maxTalkers = settings.studyRoomMaxTalkers;
      this.groups = [];
      this.recomputeGroups(true);
    }
    const status = studyRoomStatus(settings.studyRoomHours, now);
    if (!status.open) {
      for (const c of [...this.clients.values()]) {
        if (canAdmin(c.account)) continue;
        c.space = null;
        await this.remove(c, now);
        c.send({ t: "closed", reason: `自習室は閉まる時間になりました（${hhmm(now)}）。おつかれさまでした` });
      }
    }
    return this.clients.size === 0;
  }
}
