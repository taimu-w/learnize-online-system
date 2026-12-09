/** 特別授業（画面とサーバーで共通の型） */
import type { Role } from "./roles.js";
import type { RoomStateDto } from "./room-types.js";

/** Daily の無料枠（分。人数×時間）。仕様書「通信の構成と費用」 */
export const DAILY_FREE_MINUTES = 10_000;
/** 特別授業の対象の生徒の上限（仕様: 10人程度） */
export const SPECIAL_MAX_STUDENTS = 20;

export interface SpecialInput {
  title: string;
  subjectId: string | null;
  /** 日本時間の日付 YYYY-MM-DD */
  date: string;
  /** HH:mm */
  start: string;
  end: string;
  teacherId: string;
  studentIds: string[];
  note: string;
}

export interface SpecialStudentDto {
  id: string;
  code: string;
  name: string;
  /** 欠席の連絡をした日時 */
  absenceReportedAt: string | null;
}

/** 管理者の一覧の1行 */
export interface AdminSpecialDto {
  id: string;
  title: string;
  subjectId: string | null;
  subjectName: string | null;
  startAt: string;
  endAt: string;
  teacherId: string;
  teacherName: string;
  note: string;
  cancelled: boolean;
  students: SpecialStudentDto[];
  room: { state: RoomStateDto; opensAt: string; closesAt: string | null };
  /** いまルームの画面を開いている人 */
  inside: { name: string; role: Role }[];
  /** ルームの画面を開いた延べ時間（分、人数×時間。Daily の無料枠の目安） */
  usedMinutes: number;
}

export interface AdminSpecialView {
  lessons: AdminSpecialDto[];
  dailyConfigured: boolean;
  /** 今月の通話の目安（ルームの画面を開いていた時間の合計。人数×時間） */
  usage: { month: string; minutes: number; freeMinutes: number };
  teachers: { id: string; name: string }[];
  students: { id: string; name: string }[];
  subjects: { id: string; name: string }[];
}

/** 生徒・講師のホームに出す特別授業 */
export interface MySpecialDto {
  id: string;
  title: string;
  subjectName: string | null;
  startAt: string;
  endAt: string;
  note: string;
  cancelled: boolean;
  /** 自分（生徒）が欠席の連絡をした */
  absent: boolean;
  /** 欠席の連絡ができる（生徒で、始まる前） */
  canReportAbsence: boolean;
  /** 講師だけに出す: 対象の生徒 */
  students: { name: string; absent: boolean }[] | null;
  room: { state: RoomStateDto; opensAt: string } | null;
}

/** ルームに入る前の画面 */
export interface SpecialRoomView {
  id: string;
  title: string;
  subjectName: string | null;
  startAt: string;
  endAt: string;
  teacherName: string;
  studentCount: number;
  state: RoomStateDto;
  opensAt: string;
  closesAt: string | null;
  blockedReason: string | null;
  /** このルームでの自分の立場（自分の特別授業でない管理者は ADMIN＝見守り） */
  myRole: Role;
  dailyConfigured: boolean;
  inside: { name: string; role: Role }[];
}

export interface SpecialJoinResult {
  url: string;
  token: string;
  visitId: string;
}
