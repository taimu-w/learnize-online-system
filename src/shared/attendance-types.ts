/** 勤怠（後のリリース2）。画面とサーバーで共通の型 */

/** 勤怠での扱い（授業の状態から自動で決まる） */
export type AttendanceRule =
  | "DONE" // 実施（予定の時間＋延長）
  | "LATE_ABSENCE" // 開始1時間を切った欠席 → 減らさない
  | "SPECIAL_ABSENCE" // 特別授業の欠席 → 減らさない
  | "EARLY_ABSENCE" // 開始1時間より前の欠席連絡 → 勤怠から減らす
  | "CANCELLED"; // 取消（講師の都合など） → 勤怠から減らす

export const ATTENDANCE_RULE_LABEL: Record<AttendanceRule, string> = {
  DONE: "実施",
  LATE_ABSENCE: "直前の欠席（減らさない）",
  SPECIAL_ABSENCE: "特別授業の欠席（減らさない）",
  EARLY_ABSENCE: "欠席（1時間前までの連絡、勤怠に入れない）",
  CANCELLED: "取消（勤怠に入れない）",
};

export interface AttendanceRow {
  lessonId: string;
  startAt: string;
  endAt: string;
  /** 講師が入力した実際の終了時刻 */
  actualEndAt: string | null;
  teacherId: string;
  teacherCode: string;
  teacherName: string;
  studentCode: string;
  studentName: string;
  subjectName: string;
  kind: "REFLECTION" | "SPECIAL" | "MANUAL";
  status: "CONFIRMED" | "ABSENT" | "CANCELLED";
  rule: AttendanceRule;
  /** 予定の分（開始〜予定終了） */
  scheduledMinutes: number;
  /** 延長の分（実施のときだけ） */
  extensionMinutes: number;
  /** 自動の計算による勤怠の分 */
  autoMinutes: number;
  /** 勤怠の分（塾長が直していればその値） */
  minutes: number;
  /** 塾長が直した分（直していなければ null） */
  adminMinutes: number | null;
  adminReason: string;
  /** 講師が実際の終了時刻を入力・変更できるか */
  teacherCanEdit: boolean;
}

export interface AttendanceTotal {
  teacherId: string;
  teacherCode: string;
  teacherName: string;
  /** 勤怠に入る授業の数（勤怠の分が0より大きい授業） */
  lessonCount: number;
  minutes: number;
  extensionMinutes: number;
  /** 塾長が直した授業の数 */
  adminEditCount: number;
}

export interface AttendanceView {
  /** 期間（日本時間の日付。to を含む） */
  from: string;
  to: string;
  totals: AttendanceTotal[];
  rows: AttendanceRow[];
}

/** 分を「3:30」のように表す */
export function formatMinutes(m: number): string {
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}
