import type { FastifyPluginAsync } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { fullName } from "../submission/context.js";
import type { NotificationsView } from "../../shared/notification-types.js";
import { getSettings } from "../admin/settings.js";

/** 塾長: 通知の記録と定時の処理の結果 */
export const adminNotificationRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("ADMIN"));
    app.get("/notifications", async (): Promise<NotificationsView> => {
      const [rows, grade] = await Promise.all([
        ctx.db.notificationLog.findMany({ orderBy: { createdAt: "desc" }, take: 300, include: { user: true } }),
        ctx.db.jobRun.findFirst({ where: { key: { startsWith: "grade-promotion:" } }, orderBy: { ranAt: "desc" } }),
      ]);
      return {
        mailConfigured: ctx.mailConfigured,
        lineConfigured: ctx.line.configured,
        rows: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          channel: r.channel as "EMAIL" | "LINE",
          toEmail: r.toEmail,
          name: r.user ? fullName(r.user) : "塾長",
          subject: r.subject,
          body: r.body,
          createdAt: r.createdAt.toISOString(),
          sentAt: r.sentAt?.toISOString() ?? null,
          status: r.status as NotificationsView["rows"][number]["status"],
          error: r.error,
        })),
        gradePromotion: grade ? { ranAt: grade.ranAt.toISOString(), ...JSON.parse(grade.summary ?? "{}") } : null,
      };
    });

    /** 設定の確認用: 塾長のメールアドレスにテストメールをすぐ送る（通知の記録には残さない） */
    app.post("/notifications/test", async (_req, reply) => {
      if (!ctx.mailer.configured) {
        return reply.code(400).send({ error: "MAIL_NOT_CONFIGURED", message: "メールの送信が設定されていません" });
      }
      const { adminEmail } = await getSettings(ctx.db);
      if (!adminEmail) {
        return reply
          .code(400)
          .send({ error: "NO_ADMIN_EMAIL", message: "「曜日・時間・締め切り」の画面で、塾長のメールアドレスを先に設定してください" });
      }
      try {
        await ctx.mailer.send({
          to: adminEmail,
          subject: "【テスト】生徒管理アプリからのメール",
          text: "生徒管理アプリのメール送信の設定ができています。\nこのメールに返信する必要はありません。",
        });
      } catch (e) {
        return reply.code(502).send({ error: "SEND_FAILED", message: `送れませんでした: ${(e as Error).message}` });
      }
      return { ok: true, to: adminEmail };
    });
  };
