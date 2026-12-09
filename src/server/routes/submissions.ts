/**
 * API: 講師のシフト提出（/api/teacher/submission）、生徒の予定提出（/api/student/submission）、管理者の提出状況
 */
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireAdmin, requireRole, type AppContext } from "../app.js";
import { badRequest, parseInput } from "../errors.js";
import { resolveWeek } from "../submission/context.js";
import { getTeacherSubmission, saveTeacherSubmission, teacherWeekAllowed } from "../submission/teacher.js";
import { getStudentSubmission, saveStudentSubmission } from "../submission/student.js";
import { submissionStatus } from "../submission/status.js";
import type { SubmissionStatusView } from "../../shared/submission-types.js";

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

type WeekQuery = { Querystring: { week?: string } };
const invalid = (message: string) => badRequest(message, "INVALID_INPUT");
const body = <S extends z.ZodType>(schema: S, value: unknown) => parseInput(schema, value, { message: "入力を確認してください", code: "INVALID_INPUT" });

/** 講師のシフト提出（対象の週から4週先まで選べる） */
export const teacherRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("TEACHER"));
    const allowedWeek = (q: string | undefined, now: Date) => {
      const weekStart = resolveWeek(q, now);
      if (!weekStart || !teacherWeekAllowed(weekStart, now)) throw invalid("この週は選べません");
      return weekStart;
    };

    app.get<WeekQuery>("/submission", async (req) => {
      const now = ctx.clock();
      return getTeacherSubmission(ctx.db, req.currentUser!.id, allowedWeek(req.query.week, now), now);
    });

    app.put("/submission", async (req) => {
      const input = body(TeacherBody, req.body);
      const now = ctx.clock();
      await saveTeacherSubmission(ctx.db, req.currentUser!.id, { ...input, weekStart: allowedWeek(input.weekStart, now) }, now);
      return { ok: true };
    });
  };

/** 生徒の予定提出 */
export const studentRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("STUDENT"));
    const week = (q: string | undefined, now: Date) => {
      const weekStart = resolveWeek(q, now);
      if (!weekStart) throw invalid("この週は選べません");
      return weekStart;
    };

    app.get<WeekQuery>("/submission", async (req) => {
      const now = ctx.clock();
      return getStudentSubmission(ctx.db, req.currentUser!.id, week(req.query.week, now), now);
    });

    app.put("/submission", async (req) => {
      const input = body(StudentBody, req.body);
      const now = ctx.clock();
      await saveStudentSubmission(ctx.db, req.currentUser!.id, { ...input, weekStart: week(input.weekStart, now) }, now);
      return { ok: true };
    });
  };

/** 管理者: 週の提出状況とメッセージ */
export const adminSubmissionRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireAdmin());

    app.get<WeekQuery>("/submissions", async (req): Promise<SubmissionStatusView> => {
      const weekStart = resolveWeek(req.query.week, ctx.clock());
      if (!weekStart) throw invalid("週の指定が正しくありません");
      return submissionStatus(ctx.db, weekStart);
    });
  };
