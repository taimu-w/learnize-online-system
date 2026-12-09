/**
 * リアルタイムの通信（WebSocket、/api/ws）でやりとりするメッセージ。
 * 映像・音声は WebRTC の P2P で直接つなぎ、サーバーは「合図（シグナリング）」と、
 * ホワイトボード・ルームのチャット・自習室の位置だけを中継する。録画・スナップショットはしない。
 */
import type { Role } from "./roles.js";
import type { WbBoard, WbItem, WbOp } from "./whiteboard.js";

/** 入る場所: リフレクションのルーム（授業ごと）、自習室、自習室の会議室 */
export type ChannelKey = `lesson:${string}` | "study" | `meeting:${string}`;

/** 中継（Cloudflare TURN）の量を数える場所 */
export type RelayPlace = "lesson" | "study" | "meeting";

/** 自習室の会議室の情報（入室したときに送る） */
export interface MeetingRoomInfo {
  id: string;
  name: string;
  /** 作った人の名前 */
  createdByName: string;
  maxPeople: number;
  /** 1人が1回に使える時間（分） */
  minutes: number;
  /** 自分が使える終わりの時刻（この時刻になると自動で出される） */
  myEndsAt: string;
  /** サーバーの今の時刻（端末の時計がずれていても、残り時間を正しく出すため） */
  serverNow: string;
}

export interface MediaState {
  mic: boolean;
  cam: boolean;
  /** 画面共有の MediaStream の id（共有していなければ null）。講師だけ */
  screen: string | null;
}

import type { AvatarLook } from "./avatar-look.js";
export type { AvatarLook };

export interface PeerInfo {
  /** 接続ごとの id（同じ人でも入り直すと変わる） */
  id: string;
  userId: string;
  name: string;
  role: Role;
  media: MediaState;
  /** 自習室だけ */
  avatar?: AvatarLook;
  x?: number;
  y?: number;
  /** 話さない（近づいても通話しない） */
  quiet?: boolean;
  /** ひとこと（例: 数学の課題中）。自習室だけ */
  status?: string;
}

export interface RoomChatMessage {
  id: string;
  userId: string;
  name: string;
  role: Role;
  body: string;
  at: string;
}

/** ルームの授業の情報（入室したときに送る） */
export interface LessonRoomInfo {
  lessonId: string;
  subjectName: string;
  startAt: string;
  endAt: string;
  teacherName: string;
  studentName: string;
}

/** WebRTC の合図の中身（SDP か ICE の候補） */
export type SignalData =
  | { kind: "description"; description: { type: "offer" | "answer" | "pranswer" | "rollback"; sdp?: string } }
  | { kind: "candidate"; candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null } | null };

// ── 画面 → サーバー ──
export type ClientMsg =
  | { t: "join"; channel: ChannelKey; media?: MediaState }
  | { t: "leave" }
  | { t: "ping" }
  | { t: "signal"; to: string; data: SignalData }
  | { t: "media"; media: MediaState }
  | { t: "chat"; body: string }
  | { t: "wb"; op: WbOp }
  /** 描いている途中の線（ほかの人の画面に途中経過を出す。ボードには残さない）。null で消す */
  | { t: "wb-draft"; item: WbItem | null }
  /** 全員のホワイトボードを同じページにする（講師・管理者） */
  | { t: "wb-goto"; page: number }
  | { t: "move"; x: number; y: number }
  | { t: "status"; quiet: boolean; status: string }
  | { t: "react"; emoji: string }
  /** 中継（TURN）でつながっていた秒数・やりとりした量（前に送ってからの分）。無料枠の目安に使う */
  | { t: "relay"; seconds: number; bytes: number };

// ── サーバー → 画面 ──
export type ServerMsg =
  | {
      t: "joined";
      channel: ChannelKey;
      self: string;
      peers: PeerInfo[];
      board?: WbBoard;
      chat?: RoomChatMessage[];
      lesson?: LessonRoomInfo;
      /** 自習室の会議室 */
      meeting?: MeetingRoomInfo;
      /** 自習室: いまの会話のグループ */
      groups?: string[][];
      /** 自習室: 閉まる時刻 */
      closesAt?: string | null;
      maxTalkers?: number;
    }
  | { t: "peer-join"; peer: PeerInfo }
  | { t: "peer-leave"; id: string }
  | { t: "peer-update"; peer: PeerInfo }
  | { t: "peer-move"; id: string; x: number; y: number }
  | { t: "signal"; from: string; data: SignalData }
  | { t: "chat"; message: RoomChatMessage }
  | { t: "wb"; op: WbOp; from: string }
  | { t: "wb-draft"; from: string; item: WbItem | null }
  | { t: "wb-goto"; page: number; from: string }
  | { t: "groups"; groups: string[][] }
  | { t: "react"; from: string; emoji: string }
  | { t: "pong" }
  | { t: "error"; code: string; message: string }
  /** ルーム: 前後の授業の様子（前の授業が延びて講師がまだ来られない、次の生徒が待っている） */
  | { t: "flow"; flow: LessonFlow }
  /** 入っていた場所から出された（別の画面で入った、自習室が閉まった など） */
  | { t: "closed"; reason: string };

/**
 * 同じ講師のほかのルームの様子（前の人が延びたときのため）
 * - teacherElsewhere: 講師がまだほかの授業のルームにいる（このルームにはいない）
 * - nextWaiting: このルームより後の授業の生徒が、ルームで講師を待っている
 */
export interface LessonFlow {
  /** 講師と生徒がそろって授業が始まった時刻（予定より遅れたら、終わりもその分ずらして表示する）。まだなら null */
  startedAt?: string | null;
  teacherElsewhere: { startAt: string; endAt: string } | null;
  nextWaiting: { startAt: string; studentName: string; subjectName: string } | null;
}

export const ROOM_CHAT_MAX_LENGTH = 2000;
/** ルームのチャットを覚えておく数（保存はしない。ルームが閉じると消える） */
export const ROOM_CHAT_KEEP = 200;
