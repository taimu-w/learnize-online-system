/**
 * API: 質問機能（/api/student/questions・/api/teacher/questions・/api/admin/questions）
 */
import type { FastifyPluginAsync } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { badRequest, parseInput } from "../errors.js";
import {
  adminQuestions,
  answerCounts,
  approveAnswer,
  AssignSchema,
  assignQuestion,
  BodySchema,
  createQuestion,
  returnAnswer,
  ReturnSchema,
  studentQuestions,
  submitAnswer,
  teacherQuestions,
} from "../questions/service.js";
import { jstMonthKey, MONTH_KEY_RE } from "../../shared/time.js";
import type { AdminQuestionsView, AnswerCountsView, StaffQuestion, StudentQuestion } from "../../shared/question-types.js";

type IdParams = { Params: { id: string } };

/** 質問機能: 生徒 → 塾長が割り当て → 講師が回答 → 塾長が承認／差し戻し → 生徒に届く。各段階でメールを送る */
export const questionRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    // ── 生徒 ──
    app.get("/student/questions", { preHandler: requireRole("STUDENT") }, async (req): Promise<StudentQuestion[]> =>
      studentQuestions(ctx.db, req.currentUser!.id),
    );
    app.post("/student/questions", { preHandler: requireRole("STUDENT") }, async (req) => {
      const b = parseInput(BodySchema, req.body);
      const q = await createQuestion(ctx.db, req.currentUser!.id, b.body, ctx.clock(), b.attachmentIds);
      await ctx.notifier.notify({ type: "QUESTION_SUBMITTED", questionId: q.id });
      return { id: q.id };
    });

    // ── 講師 ──
    app.get("/teacher/questions", { preHandler: requireRole("TEACHER") }, async (req): Promise<StaffQuestion[]> =>
      teacherQuestions(ctx.db, req.currentUser!.id, ctx.clock()),
    );
    app.post<IdParams>("/teacher/questions/:id/answer", { preHandler: requireRole("TEACHER") }, async (req) => {
      const b = parseInput(BodySchema, req.body);
      const id = req.params.id;
      await submitAnswer(ctx.db, req.currentUser!.id, id, b.body, ctx.clock(), b.attachmentIds);
      await ctx.notifier.notify({ type: "ANSWER_SUBMITTED", questionId: id });
      return { ok: true };
    });

    // ── 塾長 ──
    app.get("/admin/questions", { preHandler: requireRole("ADMIN") }, async (): Promise<AdminQuestionsView> =>
      adminQuestions(ctx.db, ctx.clock()),
    );
    app.post<IdParams>("/admin/questions/:id/assign", { preHandler: requireRole("ADMIN") }, async (req) => {
      const b = parseInput(AssignSchema, req.body, { message: "講師を選んでください" });
      const id = req.params.id;
      // 同じ講師に割り当て直したときは知らせない
      if (await assignQuestion(ctx.db, id, b.teacherId, ctx.clock())) {
        await ctx.notifier.notify({ type: "QUESTION_ASSIGNED", questionId: id });
      }
      return { ok: true };
    });
    app.post<IdParams>("/admin/questions/:id/approve", { preHandler: requireRole("ADMIN") }, async (req) => {
      const id = req.params.id;
      await approveAnswer(ctx.db, id, ctx.clock());
      await ctx.notifier.notify({ type: "ANSWER_APPROVED", questionId: id });
      return { ok: true };
    });
    app.post<IdParams>("/admin/questions/:id/return", { preHandler: requireRole("ADMIN") }, async (req) => {
      const b = parseInput(ReturnSchema, req.body, { message: "直す点を書いてください" });
      const id = req.params.id;
      await returnAnswer(ctx.db, id, b.comment, ctx.clock());
      await ctx.notifier.notify({ type: "ANSWER_RETURNED", questionId: id });
      return { ok: true };
    });
    app.get<{ Querystring: { month?: string } }>(
      "/admin/questions/counts",
      { preHandler: requireRole("ADMIN") },
      async (req): Promise<AnswerCountsView> => {
        const m = req.query.month;
        if (m !== undefined && !MONTH_KEY_RE.test(m)) throw badRequest("月の指定が正しくありません");
        return answerCounts(ctx.db, m ?? jstMonthKey(ctx.clock()));
      },
    );
  };
