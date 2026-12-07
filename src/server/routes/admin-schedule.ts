import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import { resolveWeek } from "../submission/context.js";
import { snapshot } from "../notify/notifier.js";
import {
  checkLesson,
  confirmWeek,
  createLesson,
  deleteLesson,
  getBoard,
  runAutoSchedule,
  ScheduleError,
  updateLesson,
} from "../schedule/service.js";

const Week = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Draft = z.object({
  weekStart: Week,
  startAt: z.string().datetime(),
  studentId: z.string().min(1),
  subjectId: z.string().min(1),
  teacherId: z.string().min(1),
});
const WeekBody = z.object({ weekStart: Week });

/** 塾長: 自動調整・修正・確定 */
export const adminScheduleRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("ADMIN"));
    const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ error: "INVALID_INPUT", message });
    const handle = async (reply: FastifyReply, fn: () => Promise<unknown>) => {
      try {
        return reply.send(await fn());
      } catch (e) {
        if (e instanceof ScheduleError) return reply.code(409).send({ error: "SCHEDULE", message: e.message, check: e.check });
        throw e;
      }
    };
    const week = (q: unknown) => resolveWeek((q as { week?: string }).week, ctx.clock());
    const normalize = <T extends { startAt: string }>(d: T): T => ({ ...d, startAt: new Date(d.startAt).toISOString() });

    app.get("/schedule", async (req, reply) => {
      const w = week(req.query);
      if (!w) return bad(reply, "週の指定が正しくありません");
      return getBoard(ctx.db, w);
    });

    app.post("/schedule/run", async (req, reply) => {
      const body = WeekBody.safeParse(req.body);
      if (!body.success || !resolveWeek(body.data.weekStart, ctx.clock())) return bad(reply, "週の指定が正しくありません");
      return handle(reply, () => runAutoSchedule(ctx.db, body.data.weekStart));
    });

    app.post("/schedule/confirm", async (req, reply) => {
      const body = WeekBody.safeParse(req.body);
      if (!body.success || !resolveWeek(body.data.weekStart, ctx.clock())) return bad(reply, "週の指定が正しくありません");
      return handle(reply, async () => {
        const r = await confirmWeek(ctx.db, body.data.weekStart);
        await ctx.notifier.notify({ type: "WEEK_CONFIRMED", weekId: r.weekId });
        return { confirmed: r.confirmed };
      });
    });

    app.post("/lessons/check", async (req, reply) => {
      const body = Draft.extend({ excludeId: z.string().optional() }).safeParse(req.body);
      if (!body.success) return bad(reply, "入力が正しくありません");
      const { excludeId, ...draft } = body.data;
      return checkLesson(ctx.db, normalize(draft), excludeId);
    });

    app.post("/lessons", async (req, reply) => {
      const body = Draft.safeParse(req.body);
      if (!body.success) return bad(reply, "入力が正しくありません");
      return handle(reply, async () => {
        const r = await createLesson(ctx.db, normalize(body.data));
        // 確定後の追加だけ知らせる（確定前は確定のときにまとめて知らせる）
        if (r.lesson.status === "CONFIRMED") await ctx.notifier.notify({ type: "LESSON_ADDED", lesson: snapshot(r.lesson) });
        return { id: r.id, warnings: r.warnings };
      });
    });

    app.patch("/lessons/:id", async (req, reply) => {
      const body = Draft.safeParse(req.body);
      if (!body.success) return bad(reply, "入力が正しくありません");
      return handle(reply, async () => {
        const r = await updateLesson(ctx.db, (req.params as { id: string }).id, normalize(body.data));
        const changed =
          r.before.startAt.getTime() !== r.after.startAt.getTime() ||
          r.before.studentId !== r.after.studentId ||
          r.before.subjectId !== r.after.subjectId ||
          r.before.teacherId !== r.after.teacherId;
        if (r.after.status === "CONFIRMED" && changed)
          await ctx.notifier.notify({ type: "LESSON_CHANGED", before: snapshot(r.before), after: snapshot(r.after) });
        return { id: r.id, warnings: r.warnings };
      });
    });

    app.delete("/lessons/:id", async (req, reply) =>
      handle(reply, async () => {
        const lesson = await deleteLesson(ctx.db, (req.params as { id: string }).id);
        if (lesson.status === "CONFIRMED") await ctx.notifier.notify({ type: "LESSON_CANCELLED", lesson: snapshot(lesson) });
        return { ok: true };
      }),
    );
  };
