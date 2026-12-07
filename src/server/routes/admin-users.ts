import type { FastifyPluginAsync } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { resetPassword } from "../auth/service.js";

/** 塾長: 生徒・講師の一覧とパスワードのリセット（登録・編集・CSV取り込みは段階3） */
export const adminUserRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("ADMIN"));

    app.get("/users", async (req) => {
      const role = (req.query as { role?: string }).role;
      const users = await ctx.db.user.findMany({
        where: { role: role === "STUDENT" || role === "TEACHER" ? role : { in: ["STUDENT", "TEACHER"] } },
        orderBy: [{ role: "asc" }, { loginCode: "asc" }],
      });
      const now = ctx.clock();
      return users.map((u) => ({
        id: u.id,
        role: u.role,
        loginCode: u.loginCode,
        familyName: u.familyName,
        givenName: u.givenName,
        registered: u.registeredAt !== null,
        locked: u.lockedUntil !== null && u.lockedUntil > now,
      }));
    });

    app.post("/users/:id/reset-password", async (req, reply) => {
      const { id } = req.params as { id: string };
      const ok = await resetPassword(ctx.db, id);
      if (!ok) return reply.code(404).send({ error: "NOT_FOUND", message: "生徒・講師が見つかりません" });
      return reply.send({ ok: true });
    });
  };
