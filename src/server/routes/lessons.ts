import type { FastifyPluginAsync } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { LessonError, myLessons, reportAbsence } from "../lessons/service.js";
import { snapshot } from "../notify/notifier.js";
import type { MyLessonsView } from "../../shared/lesson-types.js";

/** 生徒・講師: 自分の授業と、生徒の欠席連絡 */
export const lessonRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get("/student/lessons", { preHandler: requireRole("STUDENT") }, async (req): Promise<MyLessonsView> => ({
      lessons: await myLessons(ctx.db, req.currentUser!, ctx.clock()),
    }));
    app.get("/teacher/lessons", { preHandler: requireRole("TEACHER") }, async (req): Promise<MyLessonsView> => ({
      lessons: await myLessons(ctx.db, req.currentUser!, ctx.clock()),
    }));
    app.post("/student/lessons/:id/absence", { preHandler: requireRole("STUDENT") }, async (req, reply) => {
      const now = ctx.clock();
      try {
        const { lesson, late } = await reportAbsence(ctx.db, req.currentUser!.id, (req.params as { id: string }).id, now);
        await ctx.notifier.notify({ type: "ABSENCE_REPORTED", lesson: snapshot(lesson), reportedAt: now, late });
        return { ok: true, late };
      } catch (e) {
        if (e instanceof LessonError) return reply.code(409).send({ error: "LESSON", message: e.message });
        throw e;
      }
    });
  };
