/** 専用ルーム・自習室（画面とサーバーで共通の型） */
import type { AvatarLook } from "./avatar-look.js";
import type { LessonFlow } from "./realtime-types.js";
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
  /** 自習室の会議室: 1人が1回に使える時間（分。30分） */
  meetingRoomMinutes: number;
  /** 自習室の会議室: 同時に入れる人数（3人） */
  meetingRoomMaxPeople: number;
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
  /** このルームでの自分の立場（自分の授業でない管理者は ADMIN＝見守り） */
  myRole: Role;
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

/** 管理者: リフレクションのルームの状況（1日分） */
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
  /** 自習室の会議室（今あるもの） */
  meetings: MeetingSummary[];
  /** 自習室に今いる人 */
  studyRoom: { open: boolean; closesAt: string | null; nextOpensAt: string | null; people: { name: string; role: Role }[] };
  /** Cloudflare TURN（つながらないときの中継）を設定しているか */
  turnConfigured: boolean;
}

export interface AvatarDto extends AvatarLook {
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
  /** 自習室の会議室（今あるもの） */
  meetings: MeetingSummary[];
  /** 会議室: 1人が1回に使える時間（分）と、同時に入れる人数 */
  meetingMinutes: number;
  meetingMaxPeople: number;
}

/** 自習室の会議室の一覧の1行 */
export interface MeetingSummary {
  id: string;
  /** 地図の上の会議室の番号（1から）と名前（「会議室A」など） */
  slot: number;
  roomLabel: string;
  name: string;
  createdByName: string;
  createdAt: string;
  /** いま入っている人 */
  people: { name: string; role: Role }[];
  maxPeople: number;
  full: boolean;
}

/** 会議室に入る前の画面 */
export interface MeetingRoomView extends MeetingSummary {
  minutes: number;
  /** 入れないときの理由（入れるなら null） */
  blockedReason: string | null;
  /** この会議室で、自分がもう使った時間があれば、使える終わりの時刻 */
  myEndsAt: string | null;
}

/** WebRTC の ICE サーバー（STUN と、設定があれば Cloudflare TURN） */
export interface IceServersView {
  iceServers: { urls: string | string[]; username?: string; credential?: string }[];
  turn: boolean;
}

