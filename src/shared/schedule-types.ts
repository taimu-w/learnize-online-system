/** 管理者の「日程調整」画面（自動調整・修正・確定）でやりとりする形 */
import type { SlotDto } from "./submission-types.js";

export type WeekStatus = "OPEN" | "AUTO_SCHEDULED" | "CONFIRMED";
export type LessonKind = "REFLECTION" | "SPECIAL" | "MANUAL";
export type LessonStatus = "TENTATIVE" | "CONFIRMED" | "ABSENT" | "CANCELLED";
export type StudentWeekState = "SUBMITTED" | "OFF" | "OFF_BY_ADMIN" | "NOT_SUBMITTED";

export interface BoardLesson {
  id: string;
  startAt: string;
  /** 終わり（枠の時間にとらわれず、塾長が自由に決められる） */
  endAt: string;
  studentId: string;
  subjectId: string;
  teacherId: string;
  kind: LessonKind;
  status: LessonStatus;
  /** 保存はできたが注意が必要な点（提出外の時間など） */
  warnings: string[];
}

export interface BoardTeacher {
  id: string;
  loginCode: string;
  name: string;
  offByAdmin: boolean;
  submitted: boolean;
  slots: { startAt: string; preferred: boolean; studentFilter: "ALL" | "ONLY" | "EXCEPT"; studentIds: string[] }[];
  messageToAdmin: string;
}

export interface BoardStudent {
  id: string;
  loginCode: string;
  name: string;
  state: StudentWeekState;
  availableSlots: string[];
  requests: { subjectId: string; count: number }[];
  messageToAdmin: string;
}

export interface ScheduleBoard {
  weekStart: string;
  status: WeekStatus;
  maxParallel: number;
  /** 1枠の長さ（分） */
  slotMinutes: number;
  slots: SlotDto[];
  subjects: { id: string; name: string; autoSchedule: boolean }[];
  teachers: BoardTeacher[];
  students: BoardStudent[];
  assignments: { studentId: string; subjectId: string; teacherId: string }[];
  lessons: BoardLesson[];
  /** 希望回数が1回以上なのに、1回も入っていない（生徒×教科）。自動調整の対象の教科・提出した生徒のみ */
  unmet: { studentId: string; subjectId: string }[];
  /** 希望回数に届いていない（生徒×教科） */
  shortfall: { studentId: string; subjectId: string; requested: number; assigned: number }[];
}

export interface LessonDraft {
  weekStart: string;
  /** 開始（ISO）。枠の時間でなくてもよい */
  startAt: string;
  /** 終わり（ISO）。開始と同じ日のうち */
  endAt: string;
  studentId: string;
  subjectId: string;
  teacherId: string;
}

export interface LessonCheck {
  /** 保存を止めるもの */
  errors: string[];
  /** 警告だけ（保存できる） */
  warnings: string[];
}
