/** 振り返り（仕様書「振り返り」）。見られる項目は役割で変わる（見られない項目は null） */

export type UnderstandingGrade = "A" | "B" | "C";

export interface StudentReflectionDto {
  /** できたところ */
  good: string;
  /** できなかったところ */
  bad: string;
  updatedAt: string;
}

export interface TeacherReflectionDto {
  /** 理解度評価（未記入は null） */
  understanding: UnderstandingGrade | null;
  /** 生徒へのコメント */
  comment: string;
  /** 次回引き継ぎ（生徒には見せない → 生徒が見るときは null） */
  handover: string | null;
  /** 授業報告（書いた講師と管理者だけ → それ以外は null） */
  report: string | null;
  /** 書いた講師の名前（生徒が見るときは空） */
  teacherName: string;
  updatedAt: string;
}

export interface ReflectionItem {
  lessonId: string;
  startAt: string;
  endAt: string;
  subjectId: string;
  subjectName: string;
  studentId: string;
  /** 生徒が見るときは空 */
  studentName: string;
  /** 授業の講師（生徒が見るときは空） */
  teacherName: string;
  student: StudentReflectionDto | null;
  teacher: TeacherReflectionDto | null;
  /**
   * 延長時間（その授業の講師と管理者だけ。それ以外は null）。勤怠に入る
   * locked: 講師は変えられない（ルームの記録から自動で入れた、または管理者が勤怠を直した）
   * source: ROOM = ルームの入退室から自動、TEACHER = 講師の入力
   * delayMinutes: 開始の遅れ（前の授業が延びたときなど。延長には数えない）
   */
  extension: { minutes: number; locked: boolean; source: "ROOM" | "TEACHER" | null; delayMinutes: number; adminLocked: boolean } | null;
  /** 自分が生徒の振り返りを書ける（自分の授業で、始まった後） */
  canWriteStudent: boolean;
  /** 自分が講師の振り返りを書ける（自分が講師の授業で、始まった後） */
  canWriteTeacher: boolean;
}

export interface ReflectionListView {
  items: ReflectionItem[];
  /** 続きを読むときに before に渡す値（なければ null） */
  nextBefore: string | null;
  /** 絞り込みの選択肢（講師・管理者のみ。生徒は空） */
  students: { id: string; name: string }[];
  subjects: { id: string; name: string }[];
}

export interface StudentReflectionInput {
  good: string;
  bad: string;
}

export interface TeacherReflectionInput {
  understanding: UnderstandingGrade | null;
  comment: string;
  handover: string;
  report: string;
  /** 延長時間（分）。送らなければ変えない */
  extensionMinutes?: number;
}
