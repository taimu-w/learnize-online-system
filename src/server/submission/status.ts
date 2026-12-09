/**
 * 管理者の提出状況: 週ごとに、だれが提出した・していないか
 */
import type { Db } from "../db.js";
import { weekContext } from "./context.js";
import { fullName } from "../../shared/names.js";
import type { SubmissionStatusView } from "../../shared/submission-types.js";

/** 管理者: 週の提出状況（講師・生徒ごとの提出日時・枠の数・メッセージ） */
export async function submissionStatus(db: Db, weekStart: string): Promise<SubmissionStatusView> {
  const wc = await weekContext(db, weekStart);
  // 週がまだ無い（誰も提出していない）ときは、どの提出にも当たらない id で引く
  const weekId = wc.week?.id ?? "";
  const [teachers, students, tSubs, sSubs, offs] = await Promise.all([
    db.user.findMany({ where: { role: "TEACHER" }, orderBy: { loginCode: "asc" } }),
    db.user.findMany({ where: { role: "STUDENT" }, orderBy: { loginCode: "asc" } }),
    db.teacherSubmission.findMany({
      where: { weekId },
      include: { slots: true, messages: { include: { targets: { include: { student: true } } } } },
    }),
    db.studentSubmission.findMany({
      where: { weekId },
      include: { slots: true, requests: { include: { subject: true } } },
    }),
    db.weekOff.findMany({ where: { weekId } }),
  ]);
  const offIds = new Set(offs.map((o) => o.userId));
  return {
    weekStart,
    teacherDeadline: wc.teacherDeadline.toISOString(),
    studentDeadline: wc.studentDeadline.toISOString(),
    teachers: teachers.map((t) => {
      const s = tSubs.find((x) => x.teacherId === t.id);
      return {
        id: t.id,
        loginCode: t.loginCode,
        name: fullName(t),
        isOffByAdmin: offIds.has(t.id),
        submittedAt: s?.submittedAt?.toISOString() ?? null,
        slotCount: s?.slots.length ?? 0,
        preferredCount: s?.slots.filter((x) => x.preference === "PREFERRED").length ?? 0,
        messageToAdmin: s?.messageToAdmin ?? "",
        messagesToStudents: (s?.messages ?? []).map((m) => ({
          body: m.body,
          studentNames: m.targets.map((x) => fullName(x.student)),
        })),
      };
    }),
    students: students.map((st) => {
      const s = sSubs.find((x) => x.studentId === st.id);
      return {
        id: st.id,
        loginCode: st.loginCode,
        name: fullName(st),
        isOffByAdmin: offIds.has(st.id),
        submittedAt: s?.submittedAt?.toISOString() ?? null,
        isOff: s?.isOff ?? false,
        slotCount: s?.slots.length ?? 0,
        requests: (s?.requests ?? [])
          .sort((a, b) => a.subject.sortOrder - b.subject.sortOrder)
          .map((r) => ({ subject: r.subject.name, count: r.count })),
        messageToAdmin: s?.messageToAdmin ?? "",
      };
    }),
  };
}
