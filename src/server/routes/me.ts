import { createHash, randomInt } from "node:crypto";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import { birthDateToYmd } from "../../shared/birthdate.js";
import type { MyProfile } from "../../shared/profile-types.js";
import { fullName } from "../submission/context.js";
import { enqueue } from "../notify/outbox.js";
import * as M from "../notify/messages.js";

/** 確認コードの有効時間（30分） */
export const EMAIL_CODE_TTL_MS = 30 * 60_000;
/** 確認コードを送り直せるまでの間隔（60秒） */
export const EMAIL_RESEND_INTERVAL_MS = 60_000;
/** 確認コードを何回間違えたら無効にするか */
export const EMAIL_CODE_MAX_ATTEMPTS = 5;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const hashCode = (userId: string, code: string) => createHash("sha256").update(`${userId}:${code}`).digest("hex");

const fail = (reply: FastifyReply, status: number, error: string, message: string) => reply.code(status).send({ error, message });

/**
 * 生徒・講師のマイページ: 自分の情報の確認と、メールアドレスの変更。
 * メールアドレスは、新しいアドレスに送った6桁の確認コードを入れてはじめて変わる（届くことを確かめる）。
 */
export const meRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("STUDENT", "TEACHER"));

    app.get("/profile", async (req): Promise<MyProfile> => {
      const user = await ctx.db.user.findUniqueOrThrow({
        where: { id: req.currentUser!.id },
        include: { student: true, emailVerification: true },
      });
      const v = user.emailVerification;
      const pending = v && v.expiresAt > ctx.clock() && v.attempts < EMAIL_CODE_MAX_ATTEMPTS ? v : null;
      return {
        role: user.role as MyProfile["role"],
        loginCode: user.loginCode,
        familyName: user.familyName,
        givenName: user.givenName,
        familyNameKana: user.familyNameKana,
        givenNameKana: user.givenNameKana,
        birthDate: birthDateToYmd(user.birthDate),
        email: user.email ?? "",
        student: user.role === "STUDENT" ? { school: user.student?.school ?? "", grade: user.student?.grade ?? "", track: user.student?.track ?? "" } : null,
        pendingEmail: pending
          ? {
              email: pending.newEmail,
              expiresAt: pending.expiresAt.toISOString(),
              resendAvailableAt: new Date(pending.sentAt.getTime() + EMAIL_RESEND_INTERVAL_MS).toISOString(),
            }
          : null,
      };
    });

    /** 新しいメールアドレスに確認コードを送る（送り直しも同じ） */
    app.post("/email/start", async (req, reply) => {
      const body = z.object({ email: z.string().max(254) }).safeParse(req.body);
      if (!body.success) return fail(reply, 400, "INVALID_INPUT", "メールアドレスを入れてください");
      const email = body.data.email.normalize("NFKC").trim();
      if (!EMAIL_RE.test(email)) return fail(reply, 400, "INVALID_EMAIL", "メールアドレスの形が正しくありません");
      const user = await ctx.db.user.findUniqueOrThrow({ where: { id: req.currentUser!.id }, include: { emailVerification: true } });
      if (email.toLowerCase() === (user.email ?? "").toLowerCase()) {
        return fail(reply, 400, "SAME_EMAIL", "今のメールアドレスと同じです");
      }
      if (!ctx.mailer.configured) {
        return fail(reply, 503, "MAIL_NOT_CONFIGURED", "いまはメールを送れないため、変更できません。塾長に連絡してください");
      }
      const now = ctx.clock();
      const prev = user.emailVerification;
      if (prev && now.getTime() - prev.sentAt.getTime() < EMAIL_RESEND_INTERVAL_MS) {
        return fail(reply, 429, "TOO_SOON", "確認コードを送ったばかりです。1分ほど待ってからもう一度送ってください");
      }

      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const data = {
        newEmail: email,
        codeHash: hashCode(user.id, code),
        expiresAt: new Date(now.getTime() + EMAIL_CODE_TTL_MS),
        attempts: 0,
        sentAt: now,
      };
      await ctx.db.emailVerification.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
      try {
        // 確認コードはすぐに送る（通知の記録には残さない。コードを人に見せないため）
        await ctx.mailer.send({ to: email, ...M.emailVerificationCode(fullName(user), code, EMAIL_CODE_TTL_MS / 60_000) });
      } catch (e) {
        await ctx.db.emailVerification.delete({ where: { userId: user.id } }).catch(() => undefined);
        req.log.warn({ err: e }, "確認コードのメールを送れませんでした");
        return fail(reply, 502, "SEND_FAILED", "確認コードのメールを送れませんでした。アドレスを確かめて、もう一度お試しください");
      }
      return { ok: true, email };
    });

    /** 確認コードを確かめ、合えばメールアドレスを変える */
    app.post("/email/verify", async (req, reply) => {
      const body = z.object({ code: z.string().max(20) }).safeParse(req.body);
      if (!body.success) return fail(reply, 400, "INVALID_INPUT", "確認コードを入れてください");
      const code = body.data.code.normalize("NFKC").replace(/\s/g, "");
      const userId = req.currentUser!.id;
      const v = await ctx.db.emailVerification.findUnique({ where: { userId } });
      const now = ctx.clock();
      if (!v || v.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
        return fail(reply, 400, "NO_PENDING", "確認を待っている変更がありません。もう一度メールアドレスを入れてください");
      }
      if (v.expiresAt <= now) {
        await ctx.db.emailVerification.delete({ where: { userId } });
        return fail(reply, 400, "EXPIRED", "確認コードの有効時間が過ぎました。もう一度メールアドレスを入れてください");
      }
      if (hashCode(userId, code) !== v.codeHash) {
        const attempts = v.attempts + 1;
        if (attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
          await ctx.db.emailVerification.delete({ where: { userId } });
          return fail(reply, 400, "TOO_MANY_ATTEMPTS", "確認コードを続けて間違えたため、無効にしました。もう一度メールアドレスを入れてください");
        }
        await ctx.db.emailVerification.update({ where: { userId }, data: { attempts } });
        return fail(reply, 400, "WRONG_CODE", `確認コードが違います（あと${EMAIL_CODE_MAX_ATTEMPTS - attempts}回）`);
      }

      const before = await ctx.db.user.findUniqueOrThrow({ where: { id: userId } });
      await ctx.db.$transaction([
        ctx.db.user.update({ where: { id: userId }, data: { email: v.newEmail } }),
        ctx.db.emailVerification.delete({ where: { userId } }),
      ]);
      // 前のアドレスに「変更しました」と知らせる（乗っ取りに気づけるように）。送るのは定時の処理
      if (before.email) {
        await enqueue(
          ctx.db,
          [
            {
              kind: "EMAIL_CHANGED",
              dedupeKey: `email-changed:${userId}:${now.getTime()}`,
              userId,
              to: before.email,
              ...M.emailChangedNotice(fullName(before), v.newEmail),
            },
          ],
          now,
        );
      }
      return { ok: true, email: v.newEmail };
    });

    /** 確認を待っている変更をやめる */
    app.delete("/email/pending", async (req) => {
      await ctx.db.emailVerification.deleteMany({ where: { userId: req.currentUser!.id } });
      return { ok: true };
    });
  };
