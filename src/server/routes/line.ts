/**
 * API: LINE の Webhook（/api/line/webhook）、自分の連携（/api/line/me など）、管理者の LINE の状態（/api/admin/line）
 */
import type { FastifyPluginAsync } from "fastify";
import { requireAdmin, requireRole, requireSystemAdmin, type AppContext } from "../app.js";
import { issueLinkCode, lineWebhookHandler, unlinkLine, webhookStatus, type LineEvent } from "../line/link.js";
import { getSettings } from "../admin/settings.js";
import { AppError } from "../errors.js";
import { fullName } from "../../shared/names.js";
import { jstMonthKey, jstMonthStart } from "../../shared/time.js";
import type { AdminLineView, LineCheckView, MyLineView } from "../../shared/line-types.js";

/** LINE からの Webhook（署名を確かめる。ログインは不要） */
export const lineWebhookRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    // 署名の確認には、受け取ったままの本文が要る
    app.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    const handle = lineWebhookHandler(ctx.db, ctx.line, ctx.clock, (m) => app.log.warn(m));
    app.post("/webhook", async (req, reply) => {
      const raw = req.body as Buffer;
      if (!ctx.line.configured) return reply.code(503).send({ error: "LINE_NOT_CONFIGURED", message: "LINE が設定されていません" });
      if (!Buffer.isBuffer(raw) || !ctx.line.verifySignature(raw, req.headers["x-line-signature"] as string | undefined)) {
        webhookStatus.lastBadSignatureAt = ctx.clock();
        req.log.warn(
          "LINE の Webhook の署名が合いません。LINE_CHANNEL_SECRET が、Webhook URL を設定した Messaging API チャネルの「チャネルシークレット」と同じか確かめてください",
        );
        return reply.code(401).send({ error: "BAD_SIGNATURE", message: "署名が正しくありません" });
      }
      let events: LineEvent[] = [];
      try {
        events = (JSON.parse(raw.toString("utf8")) as { events?: LineEvent[] }).events ?? [];
      } catch {
        return reply.code(400).send({ error: "INVALID_INPUT", message: "本文が正しくありません" });
      }
      webhookStatus.lastOkAt = ctx.clock();
      await handle(events);
      return { ok: true };
    });
  };

/** 生徒・講師・管理者: 自分の LINE 連携 */
export const myLineRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole());
    app.get("/me", async (req): Promise<MyLineView> => {
      const me = req.currentUser!;
      const [{ lineFriendUrl }, code] = await Promise.all([
        getSettings(ctx.db),
        ctx.db.lineLinkCode.findUnique({ where: { userId: me.id } }),
      ]);
      const active = code && code.expiresAt > ctx.clock() ? code : null;
      return {
        configured: ctx.line.configured,
        friendUrl: lineFriendUrl,
        linked: !!me.lineUserId,
        linkedAt: me.lineLinkedAt?.toISOString() ?? null,
        code: active ? { code: active.code, expiresAt: active.expiresAt.toISOString() } : null,
      };
    });
    app.post("/code", async (req) => {
      if (!ctx.line.configured) throw new AppError("LINE の連携はまだ準備中です", 409, "LINE_NOT_CONFIGURED");
      const c = await issueLinkCode(ctx.db, req.currentUser!.id, ctx.clock());
      return { code: c.code, expiresAt: c.expiresAt.toISOString() };
    });
    app.delete("/link", async (req) => {
      await unlinkLine(ctx.db, req.currentUser!.id);
      return { ok: true };
    });
  };

/** 管理者: 生徒・講師の連携の状況と、今月の LINE の通数 */
export const adminLineRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireAdmin());
    app.get("/line", async (): Promise<AdminLineView> => {
      const now = ctx.clock();
      const monthStart = jstMonthStart(jstMonthKey(now));
      const [users, sentThisMonth] = await Promise.all([
        ctx.db.user.findMany({ where: { role: { in: ["STUDENT", "TEACHER"] } }, orderBy: [{ role: "asc" }, { loginCode: "asc" }] }),
        ctx.db.notificationLog.count({ where: { channel: "LINE", status: "SENT", sentAt: { gte: monthStart } } }),
      ]);
      return {
        configured: ctx.line.configured,
        sentThisMonth,
        users: users.map((u) => ({
          id: u.id,
          role: u.role as "STUDENT" | "TEACHER",
          loginCode: u.loginCode,
          name: fullName(u),
          linked: !!u.lineUserId,
          linkedAt: u.lineLinkedAt?.toISOString() ?? null,
        })),
      };
    });
    /** 設定の確認（値そのものは返さない） */
    app.get("/line/check", { preHandler: requireSystemAdmin() }, async (): Promise<LineCheckView> => {
      const d = await ctx.line.diagnose();
      return {
        ...d,
        lastOkWebhookAt: webhookStatus.lastOkAt?.toISOString() ?? null,
        lastBadSignatureAt: webhookStatus.lastBadSignatureAt?.toISOString() ?? null,
      };
    });
    /** 管理者が生徒・講師の連携を外す（LINE を替えた・間違えて連携したとき） */
    app.delete<{ Params: { userId: string } }>("/line/:userId", async (req) => {
      await unlinkLine(ctx.db, req.params.userId);
      return { ok: true };
    });
  };
