/**
 * 画面とサーバーで共通の型: 管理画面（利用者・CSV・教科・設定・担当）
 */
import type { Role } from "./roles.js";
import type { WeekdayTimeRanges } from "./time.js";

/** 管理画面の生徒・講師の一覧の1行 */
export interface AdminUserRow {
  id: string;
  role: Exclude<Role, "ADMIN">;
  loginCode: string;
  familyName: string;
  givenName: string;
  familyNameKana: string;
  givenNameKana: string;
  email: string;
  track: string;
  school: string;
  grade: string;
  firstChoiceSchool: string;
  secondChoiceSchool: string;
  club: string;
  goal: string;
  /** 生年月日 "YYYY-MM-DD"（未登録なら null。ログインに使う） */
  birthDate: string | null;
  /** 一度でもログインしたか */
  registered: boolean;
  locked: boolean;
  /** 管理者権限（講師だけ。生徒は常に false） */
  isAdmin: boolean;
  /** 塾長（管理者のトップ）か */
  isHead: boolean;
}

/** 手動登録・編集の入力（生徒だけの項目は講師では無視） */
export interface UserInput {
  loginCode: string;
  familyName: string;
  givenName: string;
  familyNameKana: string;
  givenNameKana: string;
  email: string;
  /** 生年月日。入力はいろいろな書き方を受け付け、"YYYY-MM-DD" にそろえる。空ならログインできない */
  birthDate: string;
  track?: string;
  school?: string;
  grade?: string;
  /** 以下は CSV に無い項目。undefined なら今の値を変えない */
  firstChoiceSchool?: string;
  secondChoiceSchool?: string;
  club?: string;
  goal?: string;
  /** 管理者権限（講師だけ。省略したら変えない。CSV取り込みでは変えない） */
  isAdmin?: boolean;
  /** 画面の表示用（管理者か）。サーバーは使わない */
  isHead?: boolean;
}

export type CsvKind = "students" | "teachers";

export interface CsvPreviewRow {
  /** CSVの行番号（1行目は見出し） */
  line: number;
  action: "create" | "update";
  input: UserInput;
  errors: string[];
  warnings: string[];
}

export interface CsvImportResult {
  rows: CsvPreviewRow[];
  errorCount: number;
  /** commit したとき true */
  applied: boolean;
  created: number;
  updated: number;
}

export interface SubjectRow {
  id: string;
  name: string;
  autoSchedule: boolean;
  sortOrder: number;
}

export interface SettingsDto {
  lessonWeekdays: number[];
  dayStartTime: string;
  dayEndTime: string;
  slotMinutes: number;
  /** 曜日ごとの時間帯（いつもと違う曜日だけ。キーは "0"=日 … "6"=土）。無い曜日は dayStartTime〜dayEndTime */
  weekdayTimeRanges: WeekdayTimeRanges;
  teacherDeadlineDayOffset: number;
  teacherDeadlineTime: string;
  studentOpenDayOffset: number;
  studentOpenTime: string;
  studentDeadlineDayOffset: number;
  studentDeadlineTime: string;
  teacherReminderDayOffset: number;
  teacherReminderTime: string;
  studentReminderDayOffset: number;
  studentReminderTime: string;
  noSubmissionNoticeDayOffset: number;
  noSubmissionNoticeTime: string;
  maxParallelLessons: number;
  maxWeeklyPerSubject: number;
  morningReminderTime: string;
  lessonReminderMinutesBefore: number;
  /** 塾長（管理者のトップ）の講師のID。塾長への通知はこの講師に送る。null なら送らない */
  headAdminId: string | null;
  /** LINE 公式アカウントの友だち追加のURL（空なら未設定） */
  lineFriendUrl: string;
  /** 質問の回答の期限の目安（日） */
  questionDueDays: number;
  /** 添付: 1ファイルの上限（MB） */
  attachmentMaxFileMB: number;
  /** 添付: 保存しておける合計の上限（MB。9,000まで） */
  attachmentStorageLimitMB: number;
  /** 添付: 保存しておく日数（14まで） */
  attachmentRetentionDays: number;
  /** チャット: 既読が付かないまま何時間でメール */
  chatUnreadEmailHours: number;
  /** チャット: 既読が付かないまま何時間で LINE（LINE 未連携ならメール） */
  chatUnreadLineHours: number;
}

export interface AssignmentsDto {
  students: { id: string; loginCode: string; name: string; grade: string }[];
  teachers: { id: string; loginCode: string; name: string }[];
  subjects: SubjectRow[];
  /** 生徒ID → 教科ID → 講師IDの一覧 */
  assignments: Record<string, Record<string, string[]>>;
}

export interface WeekOffDto {
  weekStart: string;
  userIds: string[];
}
