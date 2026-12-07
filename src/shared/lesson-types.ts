/** 生徒・講師が見る自分の授業 */
export interface MyLesson {
  id: string;
  startAt: string;
  endAt: string;
  subjectName: string;
  /** 講師が見るときは生徒名。生徒が見るときは空（講師名は出さない方針。Q21で確認中） */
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
}

export interface MyLessonsView {
  lessons: MyLesson[];
}
