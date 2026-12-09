/**
 * 通知の文面（件名と本文）。メールと LINE で同じ文面を使う（LINE では outbox.ts の lineText で少し直す）。
 * 生徒あての文面には講師名を出さない。
 */
import { fullName } from "../../shared/names.js";
import { HOUR_MS, jstHHMM, toJst, WEEKDAY_LABELS } from "../../shared/time.js";

export interface LessonInfo {
  startAt: Date;
  endAt: Date;
  subjectName: string;
  studentName: string;
  teacherName: string;
}
export type Audience = "STUDENT" | "TEACHER" | "ADMIN";

/** 例: 14:30（日本時間） */
export const fmtTime = (d: Date) => jstHHMM(d);
/** 例: 12/14（月） */
export const fmtDay = (d: Date) => {
  const p = toJst(d);
  return `${p.month}/${p.day}（${WEEKDAY_LABELS[p.weekday]}）`;
};
/** 例: 12/14（月）14:30 */
export const fmtDateTime = (d: Date) => `${fmtDay(d)}${fmtTime(d)}`;
const fmtLesson = (l: LessonInfo, who: Audience) => {
  const base = `${fmtDay(l.startAt)}${fmtTime(l.startAt)}〜${fmtTime(l.endAt)} ${l.subjectName}`;
  if (who === "STUDENT") return base;
  if (who === "TEACHER") return `${base}（${l.studentName}）`;
  return `${base}（生徒: ${l.studentName} / 講師: ${l.teacherName}）`;
};
/** 欠席の連絡の締め切り（開始の1時間前。lessons/service.ts の ABSENCE_DEADLINE_MINUTES と同じ） */
const absenceDeadline = (l: LessonInfo) => new Date(l.startAt.getTime() - HOUR_MS);

/** 週の呼び方。例: 「12/14（月）からの週」 */
export const weekLabel = (weekStart: Date) => `${fmtDay(weekStart)}からの週`;

type Person = { id: string; familyName: string; givenName: string };

/** 生徒・講師・教科を読み込んだ授業から、文面に使う情報を作る */
export function lessonInfoOf(l: { startAt: Date; endAt: Date; subject: { name: string }; student: Person; teacher: Person }): LessonInfo {
  return { startAt: l.startAt, endAt: l.endAt, subjectName: l.subject.name, studentName: fullName(l.student), teacherName: fullName(l.teacher) };
}

/**
 * 授業を人ごと（生徒・講師）にまとめる（週の確定・当日の朝のお知らせは1人1通）。
 * 渡した授業の順番のまま並ぶ
 */
export function groupLessonsByPerson<U extends Person>(
  lessons: { startAt: Date; endAt: Date; subject: { name: string }; student: U; teacher: U }[],
): { role: "STUDENT" | "TEACHER"; user: U; lessons: LessonInfo[] }[] {
  const people = new Map<string, { role: "STUDENT" | "TEACHER"; user: U; lessons: LessonInfo[] }>();
  for (const l of lessons) {
    const info = lessonInfoOf(l);
    for (const [role, user] of [["STUDENT", l.student], ["TEACHER", l.teacher]] as const) {
      if (!people.has(user.id)) people.set(user.id, { role, user, lessons: [] });
      people.get(user.id)!.lessons.push(info);
    }
  }
  return [...people.values()];
}

/** 呼びかけ（名前）＋本文＋アプリのURL＋自動送信の断り書き。name が null なら塾長あて（呼びかけなし） */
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
  return { subject: `【${CHANGE_TITLE[kind]}】${fmtDateTime(after.startAt)}`, text: compose(name, lines, appUrl) };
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

/** 生徒の欠席連絡（講師・管理者へ） */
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
        "心当たりがない場合は、管理者に連絡してください。",
      ],
      appUrl,
    ),
  };
}

// ───────── 質問機能（メール） ─────────

export type QuestionMailKind = "QUESTION_SUBMITTED" | "QUESTION_ASSIGNED" | "ANSWER_SUBMITTED" | "ANSWER_RETURNED" | "ANSWER_APPROVED";

/**
 * 質問の通知の文面。質問・回答の本文は入れない（数式や添付があるため、アプリで見てもらう）。
 * 生徒あてには講師の名前を出さない
 */
export function questionMail(kind: QuestionMailKind, name: string | null, q: { createdAt: Date; studentName: string; dueAt: Date }, appUrl?: string) {
  const asked = `・質問: ${fmtDateTime(q.createdAt)}`;
  switch (kind) {
    case "QUESTION_SUBMITTED":
      return {
        subject: `【質問】${q.studentName}さんから質問が届きました`,
        text: compose(name, [`${q.studentName}さんから質問が届きました。アプリで講師に割り当ててください。`, "", asked], appUrl),
      };
    case "QUESTION_ASSIGNED":
      return {
        subject: `【質問】回答をお願いします（${fmtDay(q.dueAt)}まで）`,
        text: compose(name, [`${q.studentName}さんの質問の回答をお願いします。アプリで質問を確認して、回答を出してください。`, "", asked, `・回答の期限: ${fmtDateTime(q.dueAt)}`], appUrl),
      };
    case "ANSWER_SUBMITTED":
      return {
        subject: `【質問】回答の確認をお願いします（${q.studentName}さん）`,
        text: compose(name, [`${q.studentName}さんの質問に、講師が回答を出しました。アプリで確認して、承認か差し戻しをしてください。`, "", asked], appUrl),
      };
    case "ANSWER_RETURNED":
      return {
        subject: `【質問】回答が差し戻されました（${q.studentName}さん）`,
        text: compose(name, [`${q.studentName}さんの質問の回答が、管理者から差し戻されました。アプリで直す点を確認して、回答を出し直してください。`, "", asked, `・回答の期限: ${fmtDateTime(q.dueAt)}`], appUrl),
      };
    case "ANSWER_APPROVED":
      return {
        subject: "【質問】回答が届きました",
        text: compose(name, ["あなたの質問に回答が届きました。アプリの「質問」で確認してください。", "", asked], appUrl),
      };
  }
}

// ───────── 特別授業 ─────────

export interface SpecialInfo {
  title: string;
  subjectName: string | null;
  startAt: Date;
  endAt: Date;
  note: string;
}
const fmtSpecial = (l: SpecialInfo) => `${fmtDay(l.startAt)}${fmtTime(l.startAt)}〜${fmtTime(l.endAt)} ${l.title}${l.subjectName ? `（${l.subjectName}）` : ""}`;
const SPECIAL_TITLE: Record<ChangeKind, string> = { ADDED: "特別授業のお知らせ", CHANGED: "特別授業の変更", CANCELLED: "特別授業の取消" };

export function specialChange(kind: ChangeKind, who: "STUDENT" | "TEACHER", name: string, l: SpecialInfo, appUrl?: string) {
  const head =
    kind === "ADDED" ? "特別授業があります。" : kind === "CHANGED" ? "特別授業の内容が変わりました（変更後の内容です）。" : "特別授業が取り消されました。";
  const lines = [head, "", `・${fmtSpecial(l)}`];
  if (kind !== "CANCELLED" && l.note) lines.push("", l.note);
  if (kind !== "CANCELLED") lines.push("", "当日は、アプリのホームの「特別授業」からルームに入ってください。");
  if (kind !== "CANCELLED" && who === "STUDENT") lines.push("欠席するときは、授業の開始1時間前までにアプリから連絡してください。");
  return { subject: `【${SPECIAL_TITLE[kind]}】${fmtDateTime(l.startAt)} ${l.title}`, text: compose(name, lines, appUrl) };
}

/** 対象から外れた生徒・前の講師へ */
export function specialRemovedFromYou(name: string, l: SpecialInfo, appUrl?: string) {
  return { subject: `【特別授業の変更】${fmtDateTime(l.startAt)} ${l.title}`, text: compose(name, ["次の特別授業の対象から外れました。", "", `・${fmtSpecial(l)}`], appUrl) };
}

export function specialAbsence(who: "TEACHER" | "ADMIN", name: string | null, studentName: string, l: SpecialInfo, reportedAt: Date, late: boolean, appUrl?: string) {
  return {
    subject: `【欠席連絡】${fmtDateTime(l.startAt)} ${l.title} ${studentName}`,
    text: compose(
      name,
      [
        `${studentName}さんから特別授業の欠席の連絡がありました。`,
        "",
        `・${fmtSpecial(l)}`,
        `・連絡: ${fmtDateTime(reportedAt)}${late ? "（開始1時間を切ってからの直前の欠席）" : ""}`,
      ],
      appUrl,
    ),
  };
}

// ───────── チャット ─────────

/**
 * 既読が付かないまま時間がたったチャットのお知らせ（chat/unread-notify.ts）。
 * name が null なら塾長あて。hours は「何時間以上たったか」（メール・LINE で設定が別）
 */
export function chatUnread(name: string | null, title: string, count: number, oldest: Date, hours: number, appUrl?: string) {
  return {
    subject: "【チャット】読んでいないメッセージがあります",
    text: compose(
      name,
      [`${title}に、読んでいないメッセージが${count}件あります（${fmtDateTime(oldest)}から${hours}時間以上、既読が付いていません）。`, "アプリのチャットを開いて確認してください。"],
      appUrl,
    ),
  };
}
