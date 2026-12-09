/**
 * API（管理者）: 通知の記録の一覧と、テストの送信（/api/admin/notifications）
 */
import type { FastifyPluginAsync } from "fastify";
import { requireAdmin, requireSystemAdmin, type AppContext } from "../app.js";
import { fullName } from "../../shared/names.js";
import type { NotificationsView } from "../../shared/notification-types.js";
import { getHeadAdmin } from "../admin/settings.js";
import { AppError } from "../errors.js";

/** 管理者: 通知の記録と定時の処理の結果 */
export const adminNotificationRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireAdmin());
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

    /** 設定の確認用: 塾長（管理者のトップに設定した講師）のメールアドレスにテストメールをすぐ送る（通知の記録には残さない） */
    app.post("/notifications/test", { preHandler: requireSystemAdmin() }, async () => {
      if (!ctx.mailer.configured) throw new AppError("メールの送信が設定されていません", 400, "MAIL_NOT_CONFIGURED");
      const adminEmail = (await getHeadAdmin(ctx.db))?.email ?? "";
      if (!adminEmail) {
        throw new AppError("「曜日・時間・締め切り」の画面で塾長（管理者のトップ）の講師を選び、その講師のメールアドレスを登録してください", 400, "NO_ADMIN_EMAIL");
      }
      try {
        await ctx.mailer.send({
          to: adminEmail,
          subject: "【テスト】生徒管理アプリからのメール",
          text: "生徒管理アプリのメール送信の設定ができています。\nこのメールに返信する必要はありません。",
        });
      } catch (e) {
        throw new AppError(`送れませんでした: ${(e as Error).message}`, 502, "SEND_FAILED");
      }
      return { ok: true, to: adminEmail };
    });
  };
