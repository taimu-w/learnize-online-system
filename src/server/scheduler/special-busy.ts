/**
 * 特別授業でふさがっている時間（Q47 の回答 2026-12-09: 案B）。
 * - 自動調整: 特別授業の講師・生徒は、その時間に重なる枠には入れない
 * - 塾長が手で入れるとき: 重なっていても保存はでき、警告だけ出す
 * 取り消した特別授業と、欠席の連絡をした生徒はふさがない
 */
import type { Db } from "../db.js";
import { addDays, jstDayStart } from "../../shared/time.js";

export interface SpecialBusy {
  title: string;
  startAt: Date;
  endAt: Date;
  teacherId: string;
  /** 出る予定の生徒（欠席の連絡をした生徒は除く） */
  studentIds: string[];
}

/** 対象週（月曜〜日曜、日本時間）に重なる特別授業 */
export async function specialBusyOfWeek(db: Db, weekStart: string): Promise<SpecialBusy[]> {
  const rows = await db.specialLesson.findMany({
    where: {
      cancelledAt: null,
      startAt: { lt: jstDayStart(addDays(weekStart, 7)) },
      endAt: { gt: jstDayStart(weekStart) },
    },
    include: { students: true },
  });
  return rows.map((l) => ({
    title: l.title,
    startAt: l.startAt,
    endAt: l.endAt,
    teacherId: l.teacherId,
    studentIds: l.students.filter((s) => !s.absenceReportedAt).map((s) => s.studentId),
  }));
}
