/**
 * 通知のきっかけ（出来事）を受け取る窓口。送る処理は email-notifier.ts。
 */
export interface LessonSnapshot {
  id: string;
  startAt: Date;
  endAt: Date;
  studentId: string;
  subjectId: string;
  teacherId: string;
}

export type NotifyEvent =
  /** 管理者が週を確定した → 生徒・講師に確定のお知らせ */
  | { type: "WEEK_CONFIRMED"; weekId: string }
  /** 確定後に管理者が授業を追加した → 生徒・講師・管理者 */
  | { type: "LESSON_ADDED"; lesson: LessonSnapshot }
  /** 確定後に塾長が授業を変えた（変更前と変更後） → 生徒・講師・塾長（生徒・講師が変わったら前の人にも） */
  | { type: "LESSON_CHANGED"; before: LessonSnapshot; after: LessonSnapshot }
  /** 確定後に管理者が授業を取り消した → 生徒・講師・管理者 */
  | { type: "LESSON_CANCELLED"; lesson: LessonSnapshot }
  /** 生徒が欠席を連絡した→ 講師・塾長（LINE 連携済みなら LINE、未連携ならメール） */
  | { type: "ABSENCE_REPORTED"; lesson: LessonSnapshot; reportedAt: Date; late: boolean }
  /**
   * 質問機能（メールで知らせる。LINE は使わない）
   * - QUESTION_SUBMITTED: 生徒が質問を送った → 管理者
   * - QUESTION_ASSIGNED: 管理者が講師に割り当てた → 講師
   * - ANSWER_SUBMITTED: 講師が回答を出した → 管理者
   * - ANSWER_RETURNED: 管理者が回答を差し戻した → 講師
   * - ANSWER_APPROVED: 管理者が回答を承認した → 生徒
   */
  | { type: "QUESTION_SUBMITTED" | "QUESTION_ASSIGNED" | "ANSWER_SUBMITTED" | "ANSWER_RETURNED" | "ANSWER_APPROVED"; questionId: string }
  /**
   * 特別授業（管理者が登録・変更・取消した → 対象の生徒と講師。外れた生徒・前の講師にも）。当日の変更は LINE 連携済みなら LINE
   */
  | { type: "SPECIAL_LESSON"; kind: "ADDED" | "CHANGED" | "CANCELLED"; specialLessonId: string; removedStudentIds?: string[]; previousTeacherId?: string | null }
  /** 特別授業の欠席連絡 → 講師・管理者 */
  | { type: "SPECIAL_ABSENCE"; specialLessonId: string; studentId: string; reportedAt: Date; late: boolean };

export interface Notifier {
  notify(event: NotifyEvent): Promise<void>;
}

/** 何もしない */
export const noopNotifier: Notifier = { notify: async () => {} };

/** テスト用: 受け取った出来事をためる */
export function recordingNotifier() {
  const events: NotifyEvent[] = [];
  return { events, notify: async (e: NotifyEvent) => void events.push(e) };
}

export const snapshot = (l: LessonSnapshot): LessonSnapshot => ({
  id: l.id,
  startAt: l.startAt,
  endAt: l.endAt,
  studentId: l.studentId,
  subjectId: l.subjectId,
  teacherId: l.teacherId,
});
