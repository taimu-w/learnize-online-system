/**
 * 通知の受け取り方（生徒・講師が自分で決める。2026-12-09 ユーザーの指示）
 * 通知の種類ごとに「メールで受け取る」「LINE で受け取る」を ON・OFF する。
 * 何も変えていない種類は、塾の決まり（docs/spec/09-line.md の表）のとおりに送る。
 * LINE で送る種類はメールに変えられるが、メールで送る種類は LINE に変えられない（2026-12-09 ユーザーの指示）
 */

export type Channel = "email" | "line";
export interface ChannelPref {
  email: boolean;
  line: boolean;
}
/** 種類 → 受け取り方。本人が変えた種類だけ入る */
export type NotifyPrefs = Partial<Record<NotifyGroup, ChannelPref>>;

export const NOTIFY_GROUPS = [
  { key: "WEEK_CONFIRMED", label: "日程の確定", roles: ["STUDENT", "TEACHER"], line: true },
  { key: "LESSON_CHANGE_TODAY", label: "当日の授業の変更・取消", roles: ["STUDENT", "TEACHER"], line: true },
  { key: "LESSON_CHANGE", label: "授業の変更・取消（当日以外）", roles: ["STUDENT", "TEACHER"], line: false },
  { key: "SUBMISSION_REMINDER", label: "提出のお願い（締め切り前）", roles: ["STUDENT", "TEACHER"], line: true },
  { key: "NO_SUBMISSION_NOTICE", label: "予定を出さなかった週の連絡", roles: ["STUDENT"], line: true },
  { key: "ABSENCE", label: "生徒の欠席連絡", roles: ["TEACHER"], line: true },
  { key: "MORNING_REMINDER", label: "授業当日の朝のリマインド", roles: ["STUDENT", "TEACHER"], line: false },
  { key: "BEFORE_LESSON", label: "授業の前のリマインド", roles: ["STUDENT", "TEACHER"], line: false },
  { key: "CHAT_UNREAD", label: "チャットの未読", roles: ["STUDENT", "TEACHER"], line: true },
] as const;

export type NotifyGroup = (typeof NOTIFY_GROUPS)[number]["key"];
export const NOTIFY_GROUP_KEYS = NOTIFY_GROUPS.map((g) => g.key) as [NotifyGroup, ...NotifyGroup[]];

/** LINE で受け取れる種類か（塾の決まりで LINE の種類だけ。メールの種類は LINE に変えられない） */
export function lineAllowed(group: NotifyGroup): boolean {
  return NOTIFY_GROUPS.find((x) => x.key === group)!.line;
}

/** 塾の決まり（本人が変えていないとき）。チャットの未読は、メール（24時間）→ LINE（48時間）の両方 */
export function defaultPref(group: NotifyGroup): ChannelPref {
  if (group === "CHAT_UNREAD") return { email: true, line: true };
  const g = NOTIFY_GROUPS.find((x) => x.key === group)!;
  return { email: !g.line, line: g.line };
}

export function effectivePref(prefs: NotifyPrefs | null | undefined, group: NotifyGroup): ChannelPref {
  const p = prefs?.[group] ?? defaultPref(group);
  // LINE に変えられない種類は、保存された値にかかわらず LINE では送らない
  return lineAllowed(group) ? p : { email: p.email, line: false };
}

/**
 * 通知の記録の kind（と当日の変更か）→ 受け取り方の種類。null は選べない通知（メールアドレス変更の確認など）。
 * 確定後の変更は、当日の授業なら（preferLine）LESSON_CHANGE_TODAY
 */
export function notifyGroupOf(kind: string, preferLine: boolean): NotifyGroup | null {
  switch (kind) {
    case "WEEK_CONFIRMED":
      return "WEEK_CONFIRMED";
    case "LESSON_ADDED":
    case "LESSON_CHANGED":
    case "LESSON_CANCELLED":
    case "SPECIAL_ADDED":
    case "SPECIAL_CHANGED":
    case "SPECIAL_CANCELLED":
      return preferLine ? "LESSON_CHANGE_TODAY" : "LESSON_CHANGE";
    case "TEACHER_REMINDER":
    case "STUDENT_REMINDER":
      return "SUBMISSION_REMINDER";
    case "NO_SUBMISSION_NOTICE":
      return "NO_SUBMISSION_NOTICE";
    case "ABSENCE_REPORTED":
    case "SPECIAL_ABSENCE":
      return "ABSENCE";
    case "MORNING_REMINDER":
      return "MORNING_REMINDER";
    case "BEFORE_LESSON":
      return "BEFORE_LESSON";
    case "CHAT_UNREAD_EMAIL":
    case "CHAT_UNREAD_LINE":
      return "CHAT_UNREAD";
    default:
      return null;
  }
}

/** 生徒・講師の「通知の受け取り方」の画面 */
export interface MyNotifyPrefsView {
  /** LINE と連携しているか（していなければ LINE が ON でもメールで届く） */
  lineLinked: boolean;
  /** LINE の設定がある（連携できる）か */
  lineConfigured: boolean;
  /** lineAllowed: LINE で受け取れる種類か（false ならメールだけ） */
  rows: { key: NotifyGroup; label: string; email: boolean; line: boolean; lineAllowed: boolean; changed: boolean }[];
}
