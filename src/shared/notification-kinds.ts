/**
 * 通知の種類（管理画面で、メール・LINE それぞれ ON・OFF を切り替える単位）。
 * 通知の記録（NotificationLog.kind）の値は notifyKindOf で種類にまとめる。
 */
export const NOTIFY_KINDS = [
  { key: "WEEK_CONFIRMED", label: "日程の確定", to: "生徒・講師", email: true },
  { key: "LESSON_CHANGE", label: "確定後の追加・変更・取消", to: "生徒・講師・塾長", email: true },
  { key: "TEACHER_REMINDER", label: "講師への提出の催促", to: "未提出の講師", email: true },
  { key: "STUDENT_REMINDER", label: "生徒への提出の催促", to: "未提出の生徒", email: true },
  { key: "NO_SUBMISSION_NOTICE", label: "未提出だった生徒への連絡", to: "未提出の生徒", email: true },
  { key: "MORNING_REMINDER", label: "授業当日の朝のリマインド", to: "生徒・講師", email: true },
  { key: "BEFORE_LESSON", label: "授業前のリマインド", to: "生徒・講師", email: true },
  /** 欠席はメールでは送らない（Q20: LINEで知らせる） */
  { key: "ABSENCE", label: "生徒の欠席連絡", to: "講師・塾長", email: false },
] as const;

export type NotifyKind = (typeof NOTIFY_KINDS)[number]["key"];
export const NOTIFY_KIND_KEYS = NOTIFY_KINDS.map((k) => k.key) as [NotifyKind, ...NotifyKind[]];

/** 通知の記録の kind（例: LESSON_ADDED）→ ON・OFF の種類（例: LESSON_CHANGE） */
export function notifyKindOf(logKind: string): string {
  if (logKind === "LESSON_ADDED" || logKind === "LESSON_CHANGED" || logKind === "LESSON_CANCELLED") return "LESSON_CHANGE";
  return logKind;
}

export interface ChannelSwitches {
  emailEnabled: boolean;
  emailOffKinds: string[];
}

/** メールで送るか（全体のスイッチがONで、その種類がOFFになっていない） */
export function emailAllowed(s: ChannelSwitches, logKind: string): boolean {
  return s.emailEnabled && !s.emailOffKinds.includes(notifyKindOf(logKind));
}
