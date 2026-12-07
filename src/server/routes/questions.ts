import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import {
  adminQuestions,
  answerCounts,
  approveAnswer,
  AssignSchema,
  assignQuestion,
  BodySchema,
  createQuestion,
  QuestionError,
  returnAnswer,
  ReturnSchema,
  studentQuestions,
  submitAnswer,
  teacherQuestions,
} from "../questions/service.js";
import { toJst } from "../../shared/time.js";
import { AttachmentError } from "../attachments/service.js";
import type { AdminQuestionsView, AnswerCountsView, StaffQuestion, StudentQuestion } from "../../shared/question-types.js";

const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ error: "BAD_REQUEST", message });

/** 業務上のエラー（QuestionError）は 409 で返す */
async function guard(reply: FastifyReply, fn: () => Promise<unknown>) {
  try {
    await fn();
    return { ok: true };
  } catch (e) {
    if (e instanceof QuestionError) return reply.code(409).send({ error: "QUESTION", message: e.message });
    if (e instanceof AttachmentError) return reply.code(e.status).send({ error: "ATTACHMENT", message: e.message });
    throw e;
  }
}

/** 質問機能: 生徒 → 塾長が割り当て → 講師が回答 → 塾長が承認／差し戻し → 生徒に届く。各段階でメールを送る（Q30回答） */
export const questionRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    // 生徒
    app.get("/student/questions", { preHandler: requireRole("STUDENT") }, async (req): Promise<StudentQuestion[]> =>
      studentQuestions(ctx.db, req.currentUser!.id),
    );
    app.post("/student/questions", { preHandler: requireRole("STUDENT") }, async (req, reply) => {
      const b = BodySchema.safeParse(req.body);
      if (!b.success) return bad(reply, b.error.issues[0]!.message);
      try {
        const q = await createQuestion(ctx.db, req.currentUser!.id, b.data.body, ctx.clock(), b.data.attachmentIds);
        await ctx.notifier.notify({ type: "QUESTION_SUBMITTED", questionId: q.id });
        return { id: q.id };
      } catch (e) {
        if (e instanceof AttachmentError) return reply.code(e.status).send({ error: "ATTACHMENT", message: e.message });
        throw e;
      }
    });

    // 講師
    app.get("/teacher/questions", { preHandler: requireRole("TEACHER") }, async (req): Promise<StaffQuestion[]> =>
      teacherQuestions(ctx.db, req.currentUser!.id, ctx.clock()),
    );
    app.post("/teacher/questions/:id/answer", { preHandler: requireRole("TEACHER") }, async (req, reply) => {
      const b = BodySchema.safeParse(req.body);
      if (!b.success) return bad(reply, b.error.issues[0]!.message);
      const id = (req.params as { id: string }).id;
      return guard(reply, async () => {
        await submitAnswer(ctx.db, req.currentUser!.id, id, b.data.body, ctx.clock(), b.data.attachmentIds);
        await ctx.notifier.notify({ type: "ANSWER_SUBMITTED", questionId: id });
      });
    });

    // 塾長
    app.get("/admin/questions", { preHandler: requireRole("ADMIN") }, async (): Promise<AdminQuestionsView> =>
      adminQuestions(ctx.db, ctx.clock()),
    );
    app.post("/admin/questions/:id/assign", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const b = AssignSchema.safeParse(req.body);
      if (!b.success) return bad(reply, "講師を選んでください");
      const id = (req.params as { id: string }).id;
      return guard(reply, async () => {
        if (await assignQuestion(ctx.db, id, b.data.teacherId, ctx.clock())) await ctx.notifier.notify({ type: "QUESTION_ASSIGNED", questionId: id });
      });
    });
    app.post("/admin/questions/:id/approve", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const id = (req.params as { id: string }).id;
      return guard(reply, async () => {
        await approveAnswer(ctx.db, id, ctx.clock());
        await ctx.notifier.notify({ type: "ANSWER_APPROVED", questionId: id });
      });
    });
    app.post("/admin/questions/:id/return", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const b = ReturnSchema.safeParse(req.body);
      if (!b.success) return bad(reply, "直す点を書いてください");
      const id = (req.params as { id: string }).id;
      return guard(reply, async () => {
        await returnAnswer(ctx.db, id, b.data.comment, ctx.clock());
        await ctx.notifier.notify({ type: "ANSWER_RETURNED", questionId: id });
      });
    });
    app.get("/admin/questions/counts", { preHandler: requireRole("ADMIN") }, async (req, reply): Promise<AnswerCountsView | void> => {
      const m = (req.query as { month?: string }).month;
      if (m !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return bad(reply, "月の指定が正しくありません");
      const now = toJst(ctx.clock());
      return answerCounts(ctx.db, m ?? `${now.year}-${String(now.month).padStart(2, "0")}`);
    });
  };
