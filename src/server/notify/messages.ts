/** メールの文面。生徒には講師名を出さない（Q21回答） */
import { WEEKDAY_LABELS, toJst } from "../../shared/time.js";

export interface LessonInfo {
  startAt: Date;
  endAt: Date;
  subjectName: string;
  studentName: string;
  teacherName: string;
}
export type Audience = "STUDENT" | "TEACHER" | "ADMIN";

const pad = (n: number) => String(n).padStart(2, "0");
export const fmtTime = (d: Date) => {
  const p = toJst(d);
  return `${pad(p.hour)}:${pad(p.minute)}`;
};
export const fmtDay = (d: Date) => {
  const p = toJst(d);
  return `${p.month}/${p.day}（${WEEKDAY_LABELS[p.weekday]}）`;
};
export const fmtDateTime = (d: Date) => `${fmtDay(d)}${fmtTime(d)}`;
const fmtLesson = (l: LessonInfo, who: Audience) => {
  const base = `${fmtDay(l.startAt)}${fmtTime(l.startAt)}〜${fmtTime(l.endAt)} ${l.subjectName}`;
  if (who === "STUDENT") return base;
  if (who === "TEACHER") return `${base}（${l.studentName}）`;
  return `${base}（生徒: ${l.studentName} / 講師: ${l.teacherName}）`;
};
const absenceDeadline = (l: LessonInfo) => new Date(l.startAt.getTime() - 60 * 60_000);

function compose(name: string | null, lines: string[], appUrl?: string) {
  return [
    ...(name ? [`${name}さん`, ""] : []),
    ...lines,
    "",
    ...(appUrl ? [`アプリ: ${appUrl}`] : []),
    "※このメールはアプリから自動で送っています。",
  ].join("\n");
}

export function weekConfirmed(who: "STUDENT" | "TEACHER", name: string, weekLabel: string, lessons: LessonInfo[], appUrl?: string) {
  return {
    subject: `【日程確定】${weekLabel}の授業`,
    text: compose(
      name,
      [
        `${weekLabel}の授業の日程が確定しました。`,
        "",
        ...lessons.map((l) => `・${fmtLesson(l, who)}`),
        ...(who === "STUDENT" ? ["", "欠席するときは、授業の開始1時間前までにアプリから連絡してください。"] : []),
      ],
      appUrl,
    ),
  };
}

export type ChangeKind = "ADDED" | "CHANGED" | "CANCELLED";
const CHANGE_TITLE: Record<ChangeKind, string> = { ADDED: "授業の追加", CHANGED: "授業の変更", CANCELLED: "授業の取消" };

export function lessonChange(kind: ChangeKind, who: Audience, name: string | null, after: LessonInfo, before?: LessonInfo, appUrl?: string) {
  const lines =
    kind === "CHANGED"
      ? ["授業の日程が変わりました。", "", `変更前: ${fmtLesson(before!, who)}`, `変更後: ${fmtLesson(after, who)}`]
      : kind === "ADDED"
        ? ["授業が追加されました。", "", `・${fmtLesson(after, who)}`]
        : ["授業が取り消されました。", "", `・${fmtLesson(after, who)}`];
  return { subject: `【${CHANGE_TITLE[kind]}】${fmtDateTime((kind === "CHANGED" ? after : after).startAt)}`, text: compose(name, lines, appUrl) };
}

/** 担当が外れた人（変更で生徒・講師が入れ替わったとき、前の人）へ */
export function lessonRemovedFromYou(who: "STUDENT" | "TEACHER", name: string, before: LessonInfo, appUrl?: string) {
  return {
    subject: `【授業の変更】${fmtDateTime(before.startAt)}`,
    text: compose(name, ["次の授業はなくなりました（担当が変わりました）。", "", `・${fmtLesson(before, who)}`], appUrl),
  };
}

export function teacherReminder(name: string, weekLabel: string, deadline: Date, appUrl?: string) {
  return {
    subject: `【お願い】${weekLabel}のシフトの提出`,
    text: compose(name, [`${weekLabel}のシフトがまだ提出されていません。`, `${fmtDateTime(deadline)}までにアプリから提出してください。`], appUrl),
  };
}

export function studentReminder(name: string, weekLabel: string, deadline: Date, appUrl?: string) {
  return {
    subject: `【お願い】${weekLabel}の予定の提出`,
    text: compose(
      name,
      [`${weekLabel}の予定がまだ提出されていません。`, `${fmtDateTime(deadline)}までにアプリから、行ける時間を選んで提出してください。`, "休みの週は「今週は休み」を選んで提出してください。"],
      appUrl,
    ),
  };
}

export function noSubmissionNotice(name: string, weekLabel: string, appUrl?: string) {
  return {
    subject: `${weekLabel}のリフレクションについて`,
    text: compose(name, [`${weekLabel}の予定が締め切りまでに提出されませんでした。`, "リフレクションしたい日があれば連絡してください。"], appUrl),
  };
}

export function morningReminder(who: "STUDENT" | "TEACHER", name: string, lessons: LessonInfo[], appUrl?: string) {
  const lines = [`今日（${fmtDay(lessons[0]!.startAt)}）の授業です。`, "", ...lessons.map((l) => `・${fmtLesson(l, who)}`)];
  if (who === "STUDENT") {
    lines.push("", "欠席するときは、アプリから次の時刻までに連絡してください。", ...lessons.map((l) => `・${fmtTime(l.startAt)}の授業 → ${fmtTime(absenceDeadline(l))}まで`));
  }
  return { subject: `【本日の授業】${fmtDay(lessons[0]!.startAt)}`, text: compose(name, lines, appUrl) };
}

export function beforeLessonReminder(who: "STUDENT" | "TEACHER", name: string, l: LessonInfo, minutes: number, appUrl?: string) {
  return {
    subject: `【まもなく授業】${fmtTime(l.startAt)}から${l.subjectName}`,
    text: compose(name, [`あと${minutes}分ほどで授業が始まります。`, "", `・${fmtLesson(l, who)}`], appUrl),
  };
}

/** 生徒の欠席連絡（講師・塾長へ。Q20） */
export function absenceReported(who: "TEACHER" | "ADMIN", name: string | null, l: LessonInfo, reportedAt: Date, late: boolean, appUrl?: string) {
  return {
    subject: `【欠席連絡】${fmtDateTime(l.startAt)} ${l.subjectName} ${l.studentName}`,
    text: compose(
      name,
      [
        `${l.studentName}さんから欠席の連絡がありました。`,
        "",
        `・${fmtLesson(l, who)}`,
        `・連絡: ${fmtDateTime(reportedAt)}${late ? "（開始1時間を切ってからの直前の欠席）" : ""}`,
      ],
      appUrl,
    ),
  };
}

/** マイページでのメールアドレスの変更: 新しいアドレスに送る確認コード */
export function emailVerificationCode(name: string, code: string, minutes: number) {
  return {
    subject: "【確認コード】メールアドレスの変更",
    text: compose(name, [
      "メールアドレスの変更を受け付けました。",
      "アプリのマイページで、次の確認コードを入れてください。",
      "",
      `確認コード: ${code}`,
      "",
      `このコードは${minutes}分間有効です。`,
      "心当たりがない場合は、このメールを無視してください（メールアドレスは変わりません）。",
    ]),
  };
}

/** メールアドレスが変わったことを、前のアドレスに知らせる */
export function emailChangedNotice(name: string, newEmail: string, appUrl?: string) {
  return {
    subject: "メールアドレスを変更しました",
    text: compose(
      name,
      [
        `アプリに登録しているメールアドレスを ${newEmail} に変更しました。`,
        "これからのお知らせは新しいアドレスに届きます。",
        "心当たりがない場合は、塾長に連絡してください。",
      ],
      appUrl,
    ),
  };
}
