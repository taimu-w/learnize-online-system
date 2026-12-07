/** 生徒・講師が見る自分の授業 */
export interface MyLesson {
  id: string;
  startAt: string;
  endAt: string;
  subjectName: string;
  /** 講師が見るときは生徒名。生徒が見るときは空（生徒には講師名を出さない） */
  partnerName: string;
  status: "CONFIRMED" | "ABSENT" | "CANCELLED";
  absenceReportedAt: string | null;
  /** 欠席の連絡が開始1時間前より後だった */
  lateAbsence: boolean;
  /** 欠席連絡ができるか（確定で、まだ始まっていない） */
  canReportAbsence: boolean;
  /** 欠席連絡の締め切り（開始1時間前）。過ぎても連絡はできる */
  absenceDeadline: string;
  /** 欠席連絡の締め切り（開始1時間前）を過ぎている（今、連絡すると「直前の欠席」） */
  pastAbsenceDeadline: boolean;
  /**
   * 前回の振り返り（まだ終わっていない確定の授業だけ）。
   * 講師には前回の「次回引き継ぎ」、生徒には前回の「できなかったところ」
   * 前回（同じ生徒・同じ教科の一つ前の確定した授業）が無ければ null。前回が未記入なら text は空文字
   */
  previousNote: { lessonStartAt: string; text: string } | null;
  /**
   * リフレクションのルーム（確定した授業だけ。今日の前後だけ）。
   * before: まだ入れない（opensAt から入れる）、open: 入れる、closed: 閉じた
   */
  room: { state: "before" | "open" | "closed"; opensAt: string } | null;
}

export interface MyLessonsView {
  lessons: MyLesson[];
}
