/** チャット（画面とサーバーで共通の型） */
import type { Role } from "./roles.js";
import type { AttachmentDto } from "./attachment-types.js";

/** 1回の発言の長さの上限（文字） */
export const CHAT_MESSAGE_MAX_LENGTH = 4000;
/** グループ名の長さの上限（文字） */
export const CHAT_GROUP_NAME_MAX_LENGTH = 50;
/** 1回に読み込む発言の数 */
export const CHAT_PAGE_SIZE = 100;

export type ChatRoomKind = "DIRECT" | "GROUP";

export interface ChatPerson {
  id: string;
  name: string;
  role: Role;
}

export interface ChatRoomSummary {
  id: string;
  kind: ChatRoomKind;
  /** グループ名、1対1なら相手の名前 */
  title: string;
  /** 自分が参加しているか（管理者は参加していない部屋も読める） */
  isMember: boolean;
  members: ChatPerson[];
  lastMessage: { body: string; senderName: string; createdAt: string; deleted: boolean } | null;
  lastMessageAt: string | null;
  /** 未読の数（参加していない部屋は 0） */
  unread: number;
}

export interface ChatMessageView {
  id: string;
  senderId: string;
  senderName: string;
  /** 削除された発言は空（管理者には削除前の文を見せる） */
  body: string;
  /** 画像・PDF（削除された発言は空。管理者には見せる） */
  attachments: AttachmentDto[];
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  mine: boolean;
  /** 自分の発言を読んだ人の数（自分以外の参加者のうち） */
  readCount: number;
}

export interface ChatRoomView {
  room: ChatRoomSummary;
  messages: ChatMessageView[];
  /** これより前の発言がまだあるか */
  hasMore: boolean;
  /** 発言できるか（参加していない管理者は読むだけ） */
  canPost: boolean;
}

export interface ChatRoomsView {
  rooms: ChatRoomSummary[];
}

export interface ChatContactsView {
  people: ChatPerson[];
}

export interface ChatGroupInput {
  name: string;
  memberIds: string[];
}
