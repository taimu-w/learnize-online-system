/**
 * 定時の処理: 4月（日本時間）に生徒の学年を1つ上げる（詳しくは gradePromotionJob）
 */
import { promoteGrade } from "../../shared/grade.js";
import { toJst } from "../../shared/time.js";
import type { Job } from "./runner.js";

export interface GradePromotionSummary {
  year: number;
  promoted: number;
  /** 形が違うため更新しなかった生徒（管理者が確認する） */
  unknown: { loginCode: string; name: string; grade: string }[];
}

/**
 * 毎年4月1日（日本時間）に学年を1つ上げる。
 * サーバーが止まっていた場合に備え、4月中なら後からでも1回だけ実行する。
 * 4月を過ぎたらその年は実行しない（使い始めの12月に、いきなり学年が上がらないように）。
 */
export const gradePromotionJob: Job = {
  name: "学年の更新",
  due(now) {
    const j = toJst(now);
    return j.month === 4 ? `grade-promotion:${j.year}` : null;
  },
  async run(tx, now): Promise<GradePromotionSummary> {
    const students = await tx.user.findMany({ where: { role: "STUDENT" }, include: { student: true }, orderBy: { loginCode: "asc" } });
    const summary: GradePromotionSummary = { year: toJst(now).year, promoted: 0, unknown: [] };
    for (const s of students) {
      if (!s.student) continue;
      const r = promoteGrade(s.student.grade);
      if (r.changed) {
        await tx.studentProfile.update({ where: { userId: s.id }, data: { grade: r.next } });
        summary.promoted++;
      } else if (r.unknown) {
        summary.unknown.push({ loginCode: s.loginCode, name: `${s.familyName} ${s.givenName}`.trim(), grade: s.student.grade });
      }
    }
    return summary;
  },
};
