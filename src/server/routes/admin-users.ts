import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireAdmin, type AppContext } from "../app.js";
import { resetPassword } from "../auth/service.js";
import { normalizeInput, upsertUser, validateUserInput } from "../admin/users.js";
import { importCsv } from "../admin/csv-import.js";
import type { AdminUserRow } from "../../shared/admin-types.js";

const UserBody = z.object({
  role: z.enum(["STUDENT", "TEACHER"]),
  loginCode: z.string(),
  familyName: z.string(),
  givenName: z.string(),
  familyNameKana: z.string(),
  givenNameKana: z.string(),
  email: z.string().default(""),
  track: z.string().optional(),
  school: z.string().optional(),
  grade: z.string().optional(),
  isAdmin: z.boolean().optional(),
});

/** 管理者: 生徒・講師の一覧・登録・編集・削除・パスワードリセット・CSV取り込み */
export const adminUserRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireAdmin());

    app.get("/users", async (req): Promise<AdminUserRow[]> => {
      const role = (req.query as { role?: string }).role;
      const users = await ctx.db.user.findMany({
        where: { role: role === "STUDENT" || role === "TEACHER" ? role : { in: ["STUDENT", "TEACHER"] } },
        include: { student: true },
        orderBy: [{ role: "asc" }, { loginCode: "asc" }],
      });
      const now = ctx.clock();
      const headId = (await ctx.db.appSettings.findUnique({ where: { id: 1 } }))?.headAdminId ?? null;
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
        registered: u.registeredAt !== null,
        locked: u.lockedUntil !== null && u.lockedUntil > now,
        isAdmin: u.role === "TEACHER" && u.isAdmin,
        isHead: u.id === headId,
      }));
    });

    // 手動登録
    app.post("/users", async (req, reply) => {
      const body = UserBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: "INVALID_INPUT", message: "入力を確認してください" });
      const input = normalizeInput(body.data);
      const { errors } = validateUserInput(body.data.role, input);
      if (await ctx.db.user.findUnique({ where: { loginCode: input.loginCode } })) {
        errors.push(`ID ${input.loginCode} はすでに使われています`);
      }
      if (errors.length) return reply.code(400).send({ error: "INVALID_INPUT", message: errors.join("\n") });
      const user = await upsertUser(ctx.db, body.data.role, { ...input, isAdmin: body.data.isAdmin });
      return reply.code(201).send({ id: user.id });
    });

    // 編集（IDは変えない）
    app.patch("/users/:id", async (req, reply) => {
      const { id } = req.params as { id: string };
      const current = await ctx.db.user.findUnique({ where: { id } });
      if (!current || current.role === "ADMIN") return reply.code(404).send({ error: "NOT_FOUND", message: "見つかりません" });
      const body = UserBody.omit({ role: true, loginCode: true }).safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: "INVALID_INPUT", message: "入力を確認してください" });
      const role = current.role;
      const input = normalizeInput({ ...body.data, loginCode: current.loginCode });
      const { errors } = validateUserInput(role, input);
      // 自分の管理者権限は外せない（管理画面に入れなくなるのを防ぐ）
      if (current.id === req.currentUser!.id && body.data.isAdmin === false) {
        errors.push("自分の管理者権限は外せません。ほかの管理者に頼んでください");
      }
      if (body.data.isAdmin === false && (await ctx.db.appSettings.findUnique({ where: { id: 1 } }))?.headAdminId === current.id) {
        errors.push("塾長（管理者のトップ）の管理者権限は外せません。先に「曜日・時間・締め切り」で塾長をほかの講師に変えてください");
      }
      if (errors.length) return reply.code(400).send({ error: "INVALID_INPUT", message: errors.join("\n") });
      await upsertUser(ctx.db, role, { ...input, isAdmin: body.data.isAdmin });
      return reply.send({ ok: true });
    });

    // 生徒（退塾・休塾）・講師の削除。完全削除で、担当・提出・授業などの記録も消える
    app.delete("/users/:id", async (req, reply) => {
      const { id } = req.params as { id: string };
      const user = await ctx.db.user.findUnique({ where: { id } });
      if (!user || user.role === "ADMIN") {
        return reply.code(404).send({ error: "NOT_FOUND", message: "生徒・講師が見つかりません" });
      }
      if (user.id === req.currentUser!.id) {
        return reply.code(400).send({ error: "INVALID_INPUT", message: "自分自身は削除できません" });
      }
      await ctx.db.user.delete({ where: { id } });
      return reply.send({ ok: true });
    });

    app.post("/users/:id/reset-password", async (req, reply) => {
      const { id } = req.params as { id: string };
      if (id === req.currentUser!.id) {
        return reply.code(400).send({ error: "INVALID_INPUT", message: "自分のパスワードはここではリセットできません" });
      }
      const ok = await resetPassword(ctx.db, id);
      if (!ok) return reply.code(404).send({ error: "NOT_FOUND", message: "生徒・講師が見つかりません" });
      return reply.send({ ok: true });
    });

    // CSV取り込み。commit=false で確認だけ、true で取り込む（エラーが0件のときだけ）
    app.post("/import/:kind", async (req, reply) => {
      const { kind } = req.params as { kind: string };
      if (kind !== "students" && kind !== "teachers") return reply.code(404).send({ error: "NOT_FOUND", message: "" });
      const body = z.object({ csv: z.string().max(1_000_000), commit: z.boolean() }).safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: "INVALID_INPUT", message: "CSVを選んでください" });
      return reply.send(await importCsv(ctx.db, kind, body.data.csv, body.data.commit));
    });
  };
