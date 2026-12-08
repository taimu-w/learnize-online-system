import type { LessonFlow } from "./realtime-types.js";
/** 専用ルーム・自習室（画面とサーバーで共通の型） */
import type { Role } from "./roles.js";

export interface StudyHourDto {
  /** 0=日 … 6=土 */
  weekday: number;
  open: string;
  close: string;
}

export interface SpaceSettingsDto {
  /** ルームに入れるのは開始の何分前から（5分） */
  roomOpenMinutesBefore: number;
  /** 予定の終了後、生徒と講師の両方が退室してから何分で閉じるか（20分） */
  roomCloseMinutesAfterLeave: number;
  /** 自習室を開く時間（載っていない曜日は開かない） */
  studyRoomHours: StudyHourDto[];
  /** 自習室で同時に話せる人数（3人） */
  studyRoomMaxTalkers: number;
}

export type RoomStateDto = "before" | "open" | "closed";

/** ルームに入る前の画面に出す情報 */
export interface LessonRoomView {
  lessonId: string;
  subjectName: string;
  startAt: string;
  endAt: string;
  teacherName: string;
  studentName: string;
  state: RoomStateDto;
  opensAt: string;
  closesAt: string | null;
  /** 入れない理由（入れるなら null） */
  blockedReason: string | null;
  /** 今入っている人 */
  inside: { name: string; role: Role }[];
  /** 前後の授業の様子（前の授業が延びて講師がまだ来られない など） */
  flow: LessonFlow;
}

export interface RoomVisitDto {
  name: string;
  role: Role;
  enteredAt: string;
  leftAt: string | null;
}

/** 塾長: リフレクションのルームの状況（1日分） */
export interface AdminRoomRow {
  lessonId: string;
  startAt: string;
  endAt: string;
  subjectName: string;
  teacherName: string;
  studentName: string;
  lessonStatus: "TENTATIVE" | "CONFIRMED" | "ABSENT" | "CANCELLED";
  state: RoomStateDto;
  opensAt: string;
  closesAt: string | null;
  /** 今入っている人 */
  inside: { name: string; role: Role }[];
  /** 生徒と講師の両方が入っている（授業中） */
  inClass: boolean;
  visits: RoomVisitDto[];
  /** 予定の終了後に生徒が退室した時刻（延長の目安）。予定どおりに終わったか、まだ分からなければ null */
  studentLeftAfterEnd: string | null;
}

export interface AdminRoomsView {
  date: string;
  rooms: AdminRoomRow[];
  /** 自習室に今いる人 */
  studyRoom: { open: boolean; closesAt: string | null; nextOpensAt: string | null; people: { name: string; role: Role }[] };
  /** Cloudflare TURN（つながらないときの中継）を設定しているか */
  turnConfigured: boolean;
}

export interface AvatarDto {
  color: string;
  emoji: string;
  nickname: string;
  /** 名前（nickname が空のときに出す） */
  defaultName: string;
}

/** 自習室に入る前の画面に出す情報 */
export interface StudySpaceView {
  open: boolean;
  closesAt: string | null;
  nextOpensAt: string | null;
  hours: StudyHourDto[];
  maxTalkers: number;
  people: number;
  avatar: AvatarDto;
  /** 自分が今入れる（または5分以内に入れる）リフレクションのルーム。自習室の「ルームの入口」に扉として出す */
  doors: { lessonId: string; label: string; startAt: string; state: RoomStateDto }[];
}

/** WebRTC の ICE サーバー（STUN と、設定があれば Cloudflare TURN） */
export interface IceServersView {
  iceServers: { urls: string | string[]; username?: string; credential?: string }[];
  turn: boolean;
}

export const AVATAR_COLORS = ["#0ea5e9", "#22c55e", "#f97316", "#ec4899", "#8b5cf6", "#eab308", "#14b8a6", "#ef4444", "#64748b"] as const;
export const AVATAR_EMOJIS = ["", "😀", "😎", "🤓", "🐱", "🐶", "🐰", "🐻", "🐼", "🦊", "🐸", "🐧", "🌟", "📚", "✏️", "🎧"] as const;
