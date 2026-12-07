/**
 * 通知のきっかけ（出来事）を受け取る窓口。
 * 段階6bでは出来事を伝えるところまで。メールを実際に送る処理は段階6cで入れる。
 */
export interface LessonSnapshot {
  id: string;
  startAt: Date;
  studentId: string;
  subjectId: string;
  teacherId: string;
}

export type NotifyEvent =
  /** 塾長が週を確定した → 生徒・講師に確定のお知らせ */
  | { type: "WEEK_CONFIRMED"; weekId: string }
  /** 確定後に塾長が授業を追加した → 生徒・講師・塾長 */
  | { type: "LESSON_ADDED"; lesson: LessonSnapshot }
  /** 確定後に塾長が授業を変えた（変更前と変更後） → 生徒・講師・塾長（生徒・講師が変わったら前の人にも） */
  | { type: "LESSON_CHANGED"; before: LessonSnapshot; after: LessonSnapshot }
  /** 確定後に塾長が授業を取り消した → 生徒・講師・塾長 */
  | { type: "LESSON_CANCELLED"; lesson: LessonSnapshot }
  /** 生徒が欠席を連絡した（メールで知らせるかは確認中: Q20） */
  | { type: "ABSENCE_REPORTED"; lesson: LessonSnapshot; reportedAt: Date; late: boolean }
  /**
   * 質問機能（Q30回答: メールで知らせる。LINE は使わない）
   * - QUESTION_SUBMITTED: 生徒が質問を送った → 塾長
   * - QUESTION_ASSIGNED: 塾長が講師に割り当てた → 講師
   * - ANSWER_SUBMITTED: 講師が回答を出した → 塾長
   * - ANSWER_RETURNED: 塾長が回答を差し戻した → 講師
   * - ANSWER_APPROVED: 塾長が回答を承認した → 生徒
   */
  | { type: "QUESTION_SUBMITTED" | "QUESTION_ASSIGNED" | "ANSWER_SUBMITTED" | "ANSWER_RETURNED" | "ANSWER_APPROVED"; questionId: string };

export interface Notifier {
  notify(event: NotifyEvent): Promise<void>;
}

/** 何もしない（段階6cで送信する実装に差し替える） */
export const noopNotifier: Notifier = { notify: async () => {} };

/** テスト用: 受け取った出来事をためる */
export function recordingNotifier() {
  const events: NotifyEvent[] = [];
  return { events, notify: async (e: NotifyEvent) => void events.push(e) };
}

export const snapshot = (l: LessonSnapshot): LessonSnapshot => ({
  id: l.id,
  startAt: l.startAt,
  studentId: l.studentId,
  subjectId: l.subjectId,
  teacherId: l.teacherId,
});
