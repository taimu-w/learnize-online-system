/**
 * API（管理者）: 教科・担当・設定・週の休み・自習室の設定（/api/admin/...）
 */
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireAdmin, type AppContext } from "../app.js";
import { checkHeadAdmin, getSettings, SettingsSchema, updateSettings } from "../admin/settings.js";
import { findWeek, getOrCreateWeek } from "../admin/weeks.js";
import { SUBJECT_ORDER } from "../admin/subjects.js";
import { fullName } from "../../shared/names.js";
import type { AssignmentsDto, SubjectRow, WeekOffDto } from "../../shared/admin-types.js";
import { defaultTargetWeek, mondayOf } from "../../shared/time.js";
import { badRequest, notFound, parseInput } from "../errors.js";
import { dateKeySchema } from "../schemas.js";

const WeekParam = dateKeySchema();
const SubjectBody = z.object({ name: z.string().trim().min(1).max(30), autoSchedule: z.boolean() });
const AssignmentBody = z.object({ teacherIds: z.array(z.string()) });
const WeekOffBody = z.object({ weekStart: WeekParam, userIds: z.array(z.string()) });

const invalid = (message: string) => badRequest(message, "INVALID_INPUT");
const input = <S extends z.ZodType>(schema: S, value: unknown, message: string) => parseInput(schema, value, { message, code: "INVALID_INPUT" });

/** 管理者: 教科・担当・設定・今週休み */
export const adminConfigRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireAdmin());

    // ── 教科 ──
    app.get("/subjects", async (): Promise<SubjectRow[]> => ctx.db.subject.findMany({ orderBy: SUBJECT_ORDER }));

    // 追加した教科は一覧の最後に並べる
    app.post("/subjects", async (req, reply) => {
      const body = input(SubjectBody, req.body, "教科名を入力してください");
      if (await ctx.db.subject.findUnique({ where: { name: body.name } })) throw invalid("同じ名前の教科があります");
      const max = await ctx.db.subject.aggregate({ _max: { sortOrder: true } });
      const s = await ctx.db.subject.create({ data: { ...body, sortOrder: (max._max.sortOrder ?? -1) + 1 } });
      return reply.code(201).send(s);
    });

    app.patch<{ Params: { id: string } }>("/subjects/:id", async (req) => {
      const { id } = req.params;
      const body = input(SubjectBody, req.body, "教科名を入力してください");
      const dup = await ctx.db.subject.findUnique({ where: { name: body.name } });
      if (dup && dup.id !== id) throw invalid("同じ名前の教科があります");
      return ctx.db.subject.update({ where: { id }, data: body });
    });

    // 教科の削除。その教科の担当・希望回数・授業の記録も消える
    app.delete<{ Params: { id: string } }>("/subjects/:id", async (req) => {
      const deleted = await ctx.db.subject.deleteMany({ where: { id: req.params.id } });
      if (deleted.count === 0) throw notFound("教科が見つかりません");
      return { ok: true };
    });

    // ── 担当 ──
    app.get("/assignments", async (): Promise<AssignmentsDto> => {
      const [students, teachers, subjects, rows] = await Promise.all([
        ctx.db.user.findMany({ where: { role: "STUDENT" }, include: { student: true }, orderBy: { loginCode: "asc" } }),
        ctx.db.user.findMany({ where: { role: "TEACHER" }, orderBy: { loginCode: "asc" } }),
        ctx.db.subject.findMany({ orderBy: SUBJECT_ORDER }),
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
    app.put<{ Params: { studentId: string; subjectId: string } }>("/assignments/:studentId/:subjectId", async (req) => {
      const { studentId, subjectId } = req.params;
      const body = input(AssignmentBody, req.body, "入力を確認してください");
      const teacherIds = [...new Set(body.teacherIds)];
      const [student, subject, teachers] = await Promise.all([
        ctx.db.user.findUnique({ where: { id: studentId } }),
        ctx.db.subject.findUnique({ where: { id: subjectId } }),
        ctx.db.user.findMany({ where: { id: { in: teacherIds }, role: "TEACHER" } }),
      ]);
      if (student?.role !== "STUDENT" || !subject || teachers.length !== teacherIds.length) {
        throw invalid("生徒・教科・講師を確認してください");
      }
      await ctx.db.$transaction([
        ctx.db.assignment.deleteMany({ where: { studentId, subjectId } }),
        ctx.db.assignment.createMany({ data: teacherIds.map((teacherId) => ({ studentId, subjectId, teacherId })) }),
      ]);
      return { teacherIds };
    });

    // ── 設定 ──
    app.get("/settings", async () => getSettings(ctx.db));

    // 問題がいくつもあるときは、すべてを改行でつないで返す
    app.put("/settings", async (req) => {
      const body = SettingsSchema.safeParse(req.body);
      if (!body.success) throw invalid([...new Set(body.error.issues.map((i) => i.message))].join("\n"));
      const headError = await checkHeadAdmin(ctx.db, body.data.headAdminId);
      if (headError) throw invalid(headError);
      return updateSettings(ctx.db, body.data);
    });

    // ── 今週休み ──
    app.get<{ Querystring: { week?: string } }>("/week-offs", async (req): Promise<WeekOffDto> => {
      const q = req.query.week;
      if (q !== undefined && !WeekParam.safeParse(q).success) throw invalid("週の指定が正しくありません");
      const weekStart = q ? mondayOf(q) : defaultTargetWeek(ctx.clock());
      const week = await findWeek(ctx.db, weekStart);
      const offs = week ? await ctx.db.weekOff.findMany({ where: { weekId: week.id } }) : [];
      return { weekStart, userIds: offs.map((o) => o.userId) };
    });

    app.put("/week-offs", async (req) => {
      const body = input(WeekOffBody, req.body, "入力を確認してください");
      const weekStart = mondayOf(body.weekStart);
      const userIds = [...new Set(body.userIds)];
      const users = await ctx.db.user.findMany({ where: { id: { in: userIds }, role: { in: ["STUDENT", "TEACHER"] } } });
      if (users.length !== userIds.length) throw invalid("生徒・講師を確認してください");
      const week = await getOrCreateWeek(ctx.db, weekStart);
      await ctx.db.$transaction([
        ctx.db.weekOff.deleteMany({ where: { weekId: week.id } }),
        ctx.db.weekOff.createMany({ data: userIds.map((userId) => ({ weekId: week.id, userId })) }),
      ]);
      return { weekStart, userIds } satisfies WeekOffDto;
    });
  };
