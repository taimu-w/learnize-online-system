import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import {
  listReflections,
  ReflectionError,
  saveStudentReflection,
  saveTeacherReflection,
  StudentReflectionSchema,
  TeacherReflectionSchema,
} from "../reflections/service.js";
import type { ReflectionListView } from "../../shared/reflection-types.js";

const QuerySchema = z.object({
  studentId: z.string().optional(),
  subjectId: z.string().optional(),
  mine: z.enum(["1", "0"]).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
});

/** 振り返り: 一覧（生徒・講師・塾長）と記入（生徒・講師） */
export const reflectionRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get("/reflections", { preHandler: requireRole() }, async (req, reply): Promise<ReflectionListView | void> => {
      const q = QuerySchema.safeParse(req.query);
      if (!q.success) return reply.code(400).send({ error: "BAD_REQUEST", message: "絞り込みの指定が正しくありません" });
      const u = req.currentUser!;
      return listReflections(ctx.db, { id: u.id, role: u.role }, ctx.clock(), {
        studentId: q.data.studentId || undefined,
        subjectId: q.data.subjectId || undefined,
        mine: q.data.mine === "1",
        before: q.data.before ? new Date(q.data.before) : undefined,
      });
    });

    app.put("/student/reflections/:lessonId", { preHandler: requireRole("STUDENT") }, async (req, reply) => {
      const body = StudentReflectionSchema.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: "BAD_REQUEST", message: body.error.issues[0]!.message });
      try {
        await saveStudentReflection(ctx.db, req.currentUser!.id, (req.params as { lessonId: string }).lessonId, body.data, ctx.clock());
        return { ok: true };
      } catch (e) {
        if (e instanceof ReflectionError) return reply.code(409).send({ error: "REFLECTION", message: e.message });
        throw e;
      }
    });

    app.put("/teacher/reflections/:lessonId", { preHandler: requireRole("TEACHER") }, async (req, reply) => {
      const body = TeacherReflectionSchema.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: "BAD_REQUEST", message: body.error.issues[0]!.message });
      try {
        await saveTeacherReflection(ctx.db, req.currentUser!.id, (req.params as { lessonId: string }).lessonId, body.data, ctx.clock());
        return { ok: true };
      } catch (e) {
        if (e instanceof ReflectionError) return reply.code(409).send({ error: "REFLECTION", message: e.message });
        throw e;
      }
    });
  };
