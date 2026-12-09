import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { requireAdmin, requireRole, type AppContext } from "../app.js";
import { resolveWeek, weekContext, fullName } from "../submission/context.js";
import { getTeacherSubmission, saveTeacherSubmission, SubmissionError, teacherWeekAllowed } from "../submission/teacher.js";
import { getStudentSubmission, saveStudentSubmission } from "../submission/student.js";
import type { SubmissionStatusView } from "../../shared/submission-types.js";

const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ error: "INVALID_INPUT", message });

async function handleSave(reply: FastifyReply, fn: () => Promise<void>) {
  try {
    await fn();
    return reply.send({ ok: true });
  } catch (e) {
    if (e instanceof SubmissionError) return reply.code(409).send({ error: "CANNOT_EDIT", message: e.message });
    throw e;
  }
}

const TeacherBody = z.object({
  weekStart: z.string(),
  slots: z
    .array(
      z.object({
        startAt: z.string(),
        preference: z.enum(["AVAILABLE", "PREFERRED"]),
        studentFilter: z.enum(["ALL", "ONLY", "EXCEPT"]),
        studentIds: z.array(z.string()),
      }),
    )
    .max(500),
  messages: z.array(z.object({ body: z.string().max(1000), studentIds: z.array(z.string()) })).max(20),
  messageToAdmin: z.string().max(2000),
});

const StudentBody = z.object({
  weekStart: z.string(),
  isOff: z.boolean(),
  messageToAdmin: z.string().max(2000),
  slots: z.array(z.string()).max(500),
  requests: z.record(z.string(), z.number().int()),
});

/** 講師のシフト提出 */
export const teacherRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("TEACHER"));

    app.get("/submission", async (req, reply) => {
      const now = ctx.clock();
      const weekStart = resolveWeek((req.query as { week?: string }).week, now);
      if (!weekStart || !teacherWeekAllowed(weekStart, now)) return bad(reply, "この週は選べません");
      return getTeacherSubmission(ctx.db, req.currentUser!.id, weekStart, now);
    });

    app.put("/submission", async (req, reply) => {
      const body = TeacherBody.safeParse(req.body);
      if (!body.success) return bad(reply, "入力を確認してください");
      const now = ctx.clock();
      const weekStart = resolveWeek(body.data.weekStart, now);
      if (!weekStart || !teacherWeekAllowed(weekStart, now)) return bad(reply, "この週は選べません");
      return handleSave(reply, () => saveTeacherSubmission(ctx.db, req.currentUser!.id, { ...body.data, weekStart }, now));
    });
  };

/** 生徒の予定提出 */
export const studentRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("STUDENT"));

    app.get("/submission", async (req, reply) => {
      const now = ctx.clock();
      const weekStart = resolveWeek((req.query as { week?: string }).week, now);
      if (!weekStart) return bad(reply, "この週は選べません");
      return getStudentSubmission(ctx.db, req.currentUser!.id, weekStart, now);
    });

    app.put("/submission", async (req, reply) => {
      const body = StudentBody.safeParse(req.body);
      if (!body.success) return bad(reply, "入力を確認してください");
      const now = ctx.clock();
      const weekStart = resolveWeek(body.data.weekStart, now);
      if (!weekStart) return bad(reply, "この週は選べません");
      return handleSave(reply, () => saveStudentSubmission(ctx.db, req.currentUser!.id, { ...body.data, weekStart }, now));
    });
  };

/** 塾長: 週の提出状況とメッセージ */
export const adminSubmissionRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireAdmin());

    app.get("/submissions", async (req, reply): Promise<SubmissionStatusView | void> => {
      const weekStart = resolveWeek((req.query as { week?: string }).week, ctx.clock());
      if (!weekStart) return bad(reply, "週の指定が正しくありません");
      const wc = await weekContext(ctx.db, weekStart);
      const weekId = wc.week?.id ?? "";
      const [teachers, students, tSubs, sSubs, offs] = await Promise.all([
        ctx.db.user.findMany({ where: { role: "TEACHER" }, orderBy: { loginCode: "asc" } }),
        ctx.db.user.findMany({ where: { role: "STUDENT" }, orderBy: { loginCode: "asc" } }),
        ctx.db.teacherSubmission.findMany({
          where: { weekId },
          include: { slots: true, messages: { include: { targets: { include: { student: true } } } } },
        }),
        ctx.db.studentSubmission.findMany({
          where: { weekId },
          include: { slots: true, requests: { include: { subject: true } } },
        }),
        ctx.db.weekOff.findMany({ where: { weekId } }),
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
    });
  };
