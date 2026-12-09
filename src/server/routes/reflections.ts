/**
 * API: 振り返り（/api/reflections・/api/student/reflections・/api/teacher/reflections）
 */
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { canAdmin, requireRole, type AppContext } from "../app.js";
import { parseInput } from "../errors.js";
import {
  listReflections,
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
  /** 管理者の画面から（管理者権限を持つ講師も、全体を管理者として見る） */
  admin: z.enum(["1", "0"]).optional(),
});

type LessonParams = { Params: { lessonId: string } };

/** 振り返り: 一覧（生徒・講師・管理者）と記入（生徒・講師） */
export const reflectionRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get("/reflections", { preHandler: requireRole() }, async (req): Promise<ReflectionListView> => {
      const q = parseInput(QuerySchema, req.query, { message: "絞り込みの指定が正しくありません" });
      const u = req.currentUser!;
      const role = q.admin === "1" && canAdmin(u) ? "ADMIN" : u.role;
      return listReflections(ctx.db, { id: u.id, role }, ctx.clock(), {
        studentId: q.studentId || undefined,
        subjectId: q.subjectId || undefined,
        mine: q.mine === "1",
        before: q.before ? new Date(q.before) : undefined,
      });
    });

    app.put<LessonParams>("/student/reflections/:lessonId", { preHandler: requireRole("STUDENT") }, async (req) => {
      const body = parseInput(StudentReflectionSchema, req.body);
      await saveStudentReflection(ctx.db, req.currentUser!.id, req.params.lessonId, body, ctx.clock());
      return { ok: true };
    });

    app.put<LessonParams>("/teacher/reflections/:lessonId", { preHandler: requireRole("TEACHER") }, async (req) => {
      const body = parseInput(TeacherReflectionSchema, req.body);
      await saveTeacherReflection(ctx.db, req.currentUser!.id, req.params.lessonId, body, ctx.clock());
      return { ok: true };
    });
  };
