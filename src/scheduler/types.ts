/** 自動調整の入力と出力（DBにも画面にも依存しない） */

export interface SchedulerSlot {
  /** 枠の識別子（開始日時のISO文字列など） */
  id: string;
  /** 日本時間の日付（"YYYY-MM-DD"）。同じ日の判定に使う */
  dateKey: string;
  /** その日の中での順番（0から）。連続かどうかの判定に使う */
  order: number;
}

export interface SchedulerTeacher {
  id: string;
  /** シフトを出した枠 */
  slots: {
    slotId: string;
    /** 「希望」なら true、「可能」なら false */
    preferred: boolean;
    studentFilter: "ALL" | "ONLY" | "EXCEPT";
    studentIds: string[];
  }[];
}

export interface SchedulerStudent {
  id: string;
  /** 行ける枠 */
  availableSlotIds: string[];
  /** 教科ごとの希望回数と担当講師（希望回数0の教科は割り当てない） */
  requests: { subjectId: string; count: number; teacherIds: string[] }[];
}

/** すでに入っている授業（手動追加・確定済みなど）。重複や部屋数の計算に入れる */
export interface ExistingLesson {
  /** 授業の枠。枠の時間にそろっていない授業は、重なる最初の枠（どの枠とも重ならなければ開始時刻） */
  slotId: string;
  teacherId: string;
  studentId: string;
  subjectId: string;
  /** ふさぐ枠（枠の時間にそろっていない授業は、重なる枠すべて）。省くと slotId だけ */
  blockSlotIds?: string[];
  /** 授業の日（YYYY-MM-DD）。省くと slotId の枠の日 */
  dateKey?: string;
}

export interface SchedulerInput {
  slots: SchedulerSlot[];
  teachers: SchedulerTeacher[];
  students: SchedulerStudent[];
  /** 同じ時間に組めるリフレクションの最大数（部屋数） */
  maxParallel: number;
  /** 教科ごとの希望回数の上限（週） */
  maxWeeklyPerSubject: number;
  existing?: ExistingLesson[];
}

export interface ScheduledLesson {
  slotId: string;
  teacherId: string;
  studentId: string;
  subjectId: string;
}

/** 優先順ごとの結果の値 */
export interface SchedulerScores {
  /** 1. 最低1回受けられた（生徒×教科）の数 */
  firstLessons: number;
  /** 2. 割り当てた授業の数 */
  totalLessons: number;
  /** 3. 講師の授業と授業の間の空き枠の数（少ないほどよい） */
  teacherGaps: number;
  /** 4. 講師の「希望」に入った授業の数 */
  preferredLessons: number;
  /** 5. 講師の出勤日数の合計（少ないほどよい） */
  teacherDays: number;
  /** 6. 講師のコマ数の最大と最小の差（少ないほどよい） */
  loadSpread: number;
  /** 7. 2部屋以上になった枠の数（少ないほどよい） */
  overlaps: number;
}

export interface SchedulerResult {
  lessons: ScheduledLesson[];
  /** 希望回数が1回以上なのに、1回も取れなかった（生徒×教科） */
  unmetFirst: { studentId: string; subjectId: string }[];
  /** 希望回数に届かなかった（生徒×教科） */
  shortfall: { studentId: string; subjectId: string; requested: number; assigned: number }[];
  scores: SchedulerScores;
}
