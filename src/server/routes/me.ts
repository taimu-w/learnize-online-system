/**
 * API: マイページ（/api/me）。自分の情報の変更、メールアドレスの変更（確認コード）
 */
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import { parseInput } from "../errors.js";
import { getProfile, updateProfile } from "../profile/service.js";
import { cancelEmailChange, startEmailChange, verifyEmailChange } from "../profile/email-change.js";
import { getNotifyPrefs, saveNotifyPrefs } from "../profile/notify-prefs.js";
import { NOTIFY_GROUP_KEYS, type MyNotifyPrefsView, type NotifyPrefs } from "../../shared/notify-prefs.js";
import { STUDENT_FIELD_KEYS, type MyProfile, type StudentFields } from "../../shared/profile-types.js";

const UpdateBody = z.object({
  birthDate: z.string().max(40),
  // 長さの上限は項目ごとに service で確かめる（ここは大きすぎる入力を断るだけ）
  student: z.object(Object.fromEntries(STUDENT_FIELD_KEYS.map((k) => [k, z.string().max(5000)])) as Record<keyof StudentFields, z.ZodString>).optional(),
});
const EmailBody = z.object({ email: z.string().max(254) });
const CodeBody = z.object({ code: z.string().max(20) });
const NotifyPrefsBody = z.object({
  prefs: z.partialRecord(z.enum(NOTIFY_GROUP_KEYS), z.object({ email: z.boolean(), line: z.boolean() })),
  /** true なら全部を塾の決まりに戻す */
  reset: z.boolean().optional(),
});
const input = <S extends z.ZodType>(schema: S, value: unknown, message: string) => parseInput(schema, value, { message, code: "INVALID_INPUT" });

/**
 * 生徒・講師のマイページ: 自分の情報の確認と変更、メールアドレスの変更（確認コードで確かめる）、通知の受け取り方
 */
export const meRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("STUDENT", "TEACHER"));

    app.get("/profile", async (req): Promise<MyProfile> => getProfile(ctx.db, req.currentUser!.id, ctx.clock()));

    app.patch("/profile", async (req) => {
      await updateProfile(ctx.db, req.currentUser!, input(UpdateBody, req.body, "入力を確かめてください"));
      return { ok: true };
    });

    app.post("/email/start", async (req) => {
      const { email } = input(EmailBody, req.body, "メールアドレスを入れてください");
      const sent = await startEmailChange(ctx.db, ctx.mailer, req.currentUser!.id, email, ctx.clock(), (msg, err) => req.log.warn({ err }, msg));
      return { ok: true, email: sent };
    });

    app.post("/email/verify", async (req) => {
      const { code } = input(CodeBody, req.body, "確認コードを入れてください");
      return { ok: true, email: await verifyEmailChange(ctx.db, req.currentUser!.id, code, ctx.clock()) };
    });

    app.get("/notify-prefs", async (req): Promise<MyNotifyPrefsView> => getNotifyPrefs(ctx.db, req.currentUser!.id, ctx.line.configured));

    app.put("/notify-prefs", async (req): Promise<MyNotifyPrefsView> => {
      const body = input(NotifyPrefsBody, req.body, "通知の設定を確かめてください");
      await saveNotifyPrefs(ctx.db, req.currentUser!.id, body.prefs as NotifyPrefs, !!body.reset);
      return getNotifyPrefs(ctx.db, req.currentUser!.id, ctx.line.configured);
    });

    app.delete("/email/pending", async (req) => {
      await cancelEmailChange(ctx.db, req.currentUser!.id);
      return { ok: true };
    });
  };
