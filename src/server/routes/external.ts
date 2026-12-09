/**
 * API: 管理画面「外部サービス」（/api/admin/external）。管理者権限を持つ講師・塾長・システム管理者
 */
import type { FastifyPluginAsync } from "fastify";
import { requireAdmin, type AppContext } from "../app.js";
import { externalServicesView } from "../external/service.js";
import { jstMonthKey } from "../../shared/time.js";
import type { ExternalServicesView } from "../../shared/external-types.js";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const externalRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Querystring: { month?: string } }>("/admin/external", { preHandler: requireAdmin() }, async (req): Promise<ExternalServicesView> => {
      const now = ctx.clock();
      const q = req.query.month;
      const month = q && MONTH_RE.test(q) ? q : jstMonthKey(now);
      return externalServicesView(ctx.db, { ice: ctx.ice, daily: ctx.daily, store: ctx.store }, month, now);
    });
  };
