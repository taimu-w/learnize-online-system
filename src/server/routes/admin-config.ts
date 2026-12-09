import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireAdmin, type AppContext } from "../app.js";
import { checkHeadAdmin, getSettings, SettingsSchema, updateSettings } from "../admin/settings.js";
import { getOrCreateWeek } from "../admin/weeks.js";
import type { AssignmentsDto, SubjectRow, WeekOffDto } from "../../shared/admin-types.js";
import { defaultTargetWeek, mondayOf } from "../../shared/time.js";

const fullName = (u: { familyName: string; givenName: string }) => `${u.familyName} ${u.givenName}`.trim();
const WeekParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** 塾長: 教科・担当・設定・今週休み */
export const adminConfigRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireAdmin());
    const bad = (message: string) => ({ error: "INVALID_INPUT", message });

    // ── 教科 ──
    app.get("/subjects", async (): Promise<SubjectRow[]> =>
      ctx.db.subject.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    );

    const SubjectBody = z.object({ name: z.string().trim().min(1).max(30), autoSchedule: z.boolean() });

    app.post("/subjects", async (req, reply) => {
      const body = SubjectBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send(bad("教科名を入力してください"));
      if (await ctx.db.subject.findUnique({ where: { name: body.data.name } })) {
        return reply.code(400).send(bad("同じ名前の教科があります"));
      }
      const max = await ctx.db.subject.aggregate({ _max: { sortOrder: true } });
      const s = await ctx.db.subject.create({ data: { ...body.data, sortOrder: (max._max.sortOrder ?? -1) + 1 } });
      return reply.code(201).send(s);
    });

    app.patch("/subjects/:id", async (req, reply) => {
      const { id } = req.params as { id: string };
      const body = SubjectBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send(bad("教科名を入力してください"));
      const dup = await ctx.db.subject.findUnique({ where: { name: body.data.name } });
      if (dup && dup.id !== id) return reply.code(400).send(bad("同じ名前の教科があります"));
      return ctx.db.subject.update({ where: { id }, data: body.data });
    });

    // 教科の削除。その教科の担当・希望回数・授業の記録も消える
    app.delete("/subjects/:id", async (req, reply) => {
      const { id } = req.params as { id: string };
      const deleted = await ctx.db.subject.deleteMany({ where: { id } });
      if (deleted.count === 0) return reply.code(404).send({ error: "NOT_FOUND", message: "教科が見つかりません" });
      return reply.send({ ok: true });
    });

    // ── 担当 ──
    app.get("/assignments", async (): Promise<AssignmentsDto> => {
      const [students, teachers, subjects, rows] = await Promise.all([
        ctx.db.user.findMany({ where: { role: "STUDENT" }, include: { student: true }, orderBy: { loginCode: "asc" } }),
        ctx.db.user.findMany({ where: { role: "TEACHER" }, orderBy: { loginCode: "asc" } }),
        ctx.db.subject.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
        ctx.db.assignment.findMany(),
      ]);
      const assignments: AssignmentsDto["assignments"] = {};
      for (const a of rows) {
        ((assignments[a.studentId] ??= {})[a.subjectId] ??= []).push(a.teacherId);
      }
      return {
        students: students.map((s) => ({ id: s.id, loginCode: s.loginCode, name: fullName(s), grade: s.student?.grade ?? "" })),
        teachers: teachers.map((t) => ({ id: t.id, loginCode: t.loginCode, name: fullName(t) })),
        subjects,
        assignments,
      };
    });

    // ある生徒・教科の担当講師をまとめて置き換える（空なら「受講なし」）
    app.put("/assignments/:studentId/:subjectId", async (req, reply) => {
      const { studentId, subjectId } = req.params as { studentId: string; subjectId: string };
      const body = z.object({ teacherIds: z.array(z.string()) }).safeParse(req.body);
      if (!body.success) return reply.code(400).send(bad("入力を確認してください"));
      const teacherIds = [...new Set(body.data.teacherIds)];
      const [student, subject, teachers] = await Promise.all([
        ctx.db.user.findUnique({ where: { id: studentId } }),
        ctx.db.subject.findUnique({ where: { id: subjectId } }),
        ctx.db.user.findMany({ where: { id: { in: teacherIds }, role: "TEACHER" } }),
      ]);
      if (student?.role !== "STUDENT" || !subject || teachers.length !== teacherIds.length) {
        return reply.code(400).send(bad("生徒・教科・講師を確認してください"));
      }
      await ctx.db.$transaction([
        ctx.db.assignment.deleteMany({ where: { studentId, subjectId } }),
        ctx.db.assignment.createMany({ data: teacherIds.map((teacherId) => ({ studentId, subjectId, teacherId })) }),
      ]);
      return reply.send({ teacherIds });
    });

    // ── 設定 ──
    app.get("/settings", async () => getSettings(ctx.db));

    app.put("/settings", async (req, reply) => {
      const body = SettingsSchema.safeParse(req.body);
      if (!body.success) {
        return reply.code(400).send(bad([...new Set(body.error.issues.map((i) => i.message))].join("\n")));
      }
      const headError = await checkHeadAdmin(ctx.db, body.data.headAdminId);
      if (headError) return reply.code(400).send(bad(headError));
      return updateSettings(ctx.db, body.data);
    });

    // ── 今週休み ──
    app.get("/week-offs", async (req, reply): Promise<WeekOffDto | void> => {
      const q = (req.query as { week?: string }).week;
      if (q !== undefined && !WeekParam.safeParse(q).success) return reply.code(400).send(bad("週の指定が正しくありません"));
      const weekStart = q ? mondayOf(q) : defaultTargetWeek(ctx.clock());
      const week = await ctx.db.week.findUnique({ where: { startDate: new Date(`${weekStart}T00:00:00Z`) } });
      const offs = week ? await ctx.db.weekOff.findMany({ where: { weekId: week.id } }) : [];
      return { weekStart, userIds: offs.map((o) => o.userId) };
    });

    app.put("/week-offs", async (req, reply) => {
      const body = z.object({ weekStart: WeekParam, userIds: z.array(z.string()) }).safeParse(req.body);
      if (!body.success) return reply.code(400).send(bad("入力を確認してください"));
      const weekStart = mondayOf(body.data.weekStart);
      const userIds = [...new Set(body.data.userIds)];
      const users = await ctx.db.user.findMany({ where: { id: { in: userIds }, role: { in: ["STUDENT", "TEACHER"] } } });
      if (users.length !== userIds.length) return reply.code(400).send(bad("生徒・講師を確認してください"));
      const week = await getOrCreateWeek(ctx.db, weekStart);
      await ctx.db.$transaction([
        ctx.db.weekOff.deleteMany({ where: { weekId: week.id } }),
        ctx.db.weekOff.createMany({ data: userIds.map((userId) => ({ weekId: week.id, userId })) }),
      ]);
      return { weekStart, userIds } satisfies WeekOffDto;
    });
  };
