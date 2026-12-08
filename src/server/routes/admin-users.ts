/**
 * API（塾長）: 利用者の一覧・追加・変更・削除、CSV 取り込み、ロックの解除（/api/admin/users・/api/admin/import）
 */
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import { unlockUser } from "../auth/service.js";
import { birthDateToYmd } from "../../shared/birthdate.js";
import { normalizeInput, upsertUser, validateUserInput } from "../admin/users.js";
import { importCsv } from "../admin/csv-import.js";
import type { AdminUserRow } from "../../shared/admin-types.js";
import { badRequest, notFound, parseInput } from "../errors.js";

const UserBody = z.object({
  role: z.enum(["STUDENT", "TEACHER"]),
  loginCode: z.string(),
  familyName: z.string(),
  givenName: z.string(),
  familyNameKana: z.string(),
  givenNameKana: z.string(),
  email: z.string().default(""),
  birthDate: z.string().default(""),
  track: z.string().optional(),
  school: z.string().optional(),
  grade: z.string().optional(),
  firstChoiceSchool: z.string().max(100).optional(),
  secondChoiceSchool: z.string().max(100).optional(),
  club: z.string().max(100).optional(),
  goal: z.string().max(1000).optional(),
});
const ImportBody = z.object({ csv: z.string().max(1_000_000), commit: z.boolean() });

const invalid = (message: string) => badRequest(message, "INVALID_INPUT");
const input = <S extends z.ZodType>(schema: S, value: unknown) => parseInput(schema, value, { message: "入力を確認してください", code: "INVALID_INPUT" });
type IdParams = { Params: { id: string } };

/** 塾長: 生徒・講師の一覧・登録・編集・削除・ロック解除・CSV取り込み */
export const adminUserRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("ADMIN"));

    app.get<{ Querystring: { role?: string } }>("/users", async (req): Promise<AdminUserRow[]> => {
      const role = req.query.role;
      const users = await ctx.db.user.findMany({
        where: { role: role === "STUDENT" || role === "TEACHER" ? role : { in: ["STUDENT", "TEACHER"] } },
        include: { student: true },
        orderBy: [{ role: "asc" }, { loginCode: "asc" }],
      });
      const now = ctx.clock();
      return users.map((u) => ({
        id: u.id,
        role: u.role as AdminUserRow["role"],
        loginCode: u.loginCode,
        familyName: u.familyName,
        givenName: u.givenName,
        familyNameKana: u.familyNameKana,
        givenNameKana: u.givenNameKana,
        email: u.email ?? "",
        track: u.student?.track ?? "",
        school: u.student?.school ?? "",
        grade: u.student?.grade ?? "",
        firstChoiceSchool: u.student?.firstChoiceSchool ?? "",
        secondChoiceSchool: u.student?.secondChoiceSchool ?? "",
        club: u.student?.club ?? "",
        goal: u.student?.goal ?? "",
        birthDate: birthDateToYmd(u.birthDate),
        registered: u.registeredAt !== null,
        locked: u.lockedUntil !== null && u.lockedUntil > now,
      }));
    });

    // 手動登録
    app.post("/users", async (req, reply) => {
      const body = input(UserBody, req.body);
      const user = normalizeInput(body);
      const { errors } = validateUserInput(body.role, user);
      if (await ctx.db.user.findUnique({ where: { loginCode: user.loginCode } })) {
        errors.push(`ID ${user.loginCode} はすでに使われています`);
      }
      if (errors.length) throw invalid(errors.join("\n"));
      const created = await upsertUser(ctx.db, body.role, user);
      return reply.code(201).send({ id: created.id });
    });

    // 編集（IDは変えない）
    app.patch<IdParams>("/users/:id", async (req) => {
      const current = await ctx.db.user.findUnique({ where: { id: req.params.id } });
      if (!current || current.role === "ADMIN") throw notFound();
      const body = input(UserBody.omit({ role: true, loginCode: true }), req.body);
      const role = current.role;
      const user = normalizeInput({ ...body, loginCode: current.loginCode });
      const { errors } = validateUserInput(role, user);
      if (errors.length) throw invalid(errors.join("\n"));
      await upsertUser(ctx.db, role, user);
      return { ok: true };
    });

    // 生徒（退塾・休塾）・講師の削除。完全削除で、担当・提出・授業などの記録も消える
    app.delete<IdParams>("/users/:id", async (req) => {
      const { id } = req.params;
      const user = await ctx.db.user.findUnique({ where: { id } });
      if (!user || user.role === "ADMIN") throw notFound("生徒・講師が見つかりません");
      await ctx.db.user.delete({ where: { id } });
      return { ok: true };
    });

    // 10回続けて間違えてロックされた生徒・講師を、30分待たずに解除する
    app.post<IdParams>("/users/:id/unlock", async (req) => {
      if (!(await unlockUser(ctx.db, req.params.id))) throw notFound("生徒・講師が見つかりません");
      return { ok: true };
    });

    // CSV取り込み。commit=false で確認だけ、true で取り込む（エラーが0件のときだけ）
    app.post<{ Params: { kind: string } }>("/import/:kind", async (req) => {
      const { kind } = req.params;
      if (kind !== "students" && kind !== "teachers") throw notFound();
      const body = parseInput(ImportBody, req.body, { message: "CSVを選んでください", code: "INVALID_INPUT" });
      return importCsv(ctx.db, kind, body.csv, body.commit);
    });
  };
