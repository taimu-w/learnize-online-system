/** 提出画面で使う型（講師・生徒・管理者で共通） */

export type Preference = "AVAILABLE" | "PREFERRED";
export type StudentFilterKind = "ALL" | "ONLY" | "EXCEPT";

/** 週の枠（日本時間の日付と開始時刻） */
export interface SlotDto {
  /** 開始日時（ISO文字列）。枠の識別に使う */
  startAt: string;
  dateKey: string;
  time: string;
}

export interface TeacherSlotInput {
  startAt: string;
  preference: Preference;
  studentFilter: StudentFilterKind;
  /** ONLY / EXCEPT の対象生徒 */
  studentIds: string[];
}

export interface TeacherMessageInput {
  body: string;
  /** 空なら担当生徒全員 */
  studentIds: string[];
}

export interface TeacherSubmissionInput {
  weekStart: string;
  slots: TeacherSlotInput[];
  messages: TeacherMessageInput[];
  messageToAdmin: string;
}

export interface TeacherSubmissionView {
  weekStart: string;
  /** 選べる週（対象の週から先） */
  weekOptions: string[];
  deadline: string;
  /** 提出済みの日時（未提出なら null） */
  submittedAt: string | null;
  canEdit: boolean;
  /** 編集できない理由 */
  lockedReason: string | null;
  /** 管理者がこの週を「今週休み」にしている */
  isOffByAdmin: boolean;
  slots: SlotDto[];
  /** 生徒指定で選べる担当生徒 */
  students: { id: string; name: string }[];
  current: Omit<TeacherSubmissionInput, "weekStart">;
  /** 前の週の提出（ワンタッチ用。この週の枠に合わせて変換済み） */
  previousSlots: TeacherSlotInput[];
}

export interface StudentSubmissionInput {
  weekStart: string;
  isOff: boolean;
  messageToAdmin: string;
  slots: string[];
  /** 教科ID → 希望回数 */
  requests: Record<string, number>;
}

export interface StudentSubmissionView {
  weekStart: string;
  openAt: string;
  deadline: string;
  submittedAt: string | null;
  canEdit: boolean;
  lockedReason: string | null;
  isOffByAdmin: boolean;
  maxWeeklyPerSubject: number;
  /** 授業のある曜日・時間の枠すべて（表の形を作るため） */
  allSlots: SlotDto[];
  /** 選べる枠（担当講師の空き枠を合わせたもの）の startAt */
  availableSlots: string[];
  /** 希望回数を入力する教科（自動調整の対象で、担当講師がいるもの） */
  subjects: { id: string; name: string }[];
  /** 講師からのメッセージ（講師名は出さない） */
  messages: string[];
  current: Omit<StudentSubmissionInput, "weekStart">;
  /** 前の週に選んだ枠（この週の枠に合わせて変換済み。選べないものは除く） */
  previousSlots: string[];
}

/** 管理者: 週の提出状況 */
export interface SubmissionStatusView {
  weekStart: string;
  teacherDeadline: string;
  studentDeadline: string;
  teachers: {
    id: string;
    loginCode: string;
    name: string;
    isOffByAdmin: boolean;
    submittedAt: string | null;
    slotCount: number;
    preferredCount: number;
    messageToAdmin: string;
    messagesToStudents: { body: string; studentNames: string[] }[];
  }[];
  students: {
    id: string;
    loginCode: string;
    name: string;
    isOffByAdmin: boolean;
    submittedAt: string | null;
    isOff: boolean;
    slotCount: number;
    requests: { subject: string; count: number }[];
    messageToAdmin: string;
  }[];
}
