/**
 * API: ログイン・初回登録・ログアウト・自分の情報（/api/auth）
 */
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { canAdmin, type AppContext } from "../app.js";
import { login, registerFirstTime, type AuthResult } from "../auth/service.js";
import { deleteSession, SESSION_COOKIE, SESSION_TTL_MS } from "../auth/session.js";
import type { ApiError, MeResponse } from "../../shared/api.js";
import type { User } from "../../generated/prisma/client.js";

export function toMe(user: User, mailConfigured: boolean): MeResponse {
  return {
    id: user.id,
    role: user.role,
    isAdmin: canAdmin(user),
    needsEmail: user.role !== "ADMIN" && !user.email && mailConfigured,
    loginCode: user.loginCode,
    familyName: user.familyName,
    givenName: user.givenName,
  };
}

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_INPUT: "入力の内容を確認してください",
  INVALID_BIRTH_DATE: "生年月日は8桁の数字で入れてください（例: 2008年4月15日 → 20080415）",
  INVALID_CREDENTIALS: "ログインコードまたは入力内容が違います",
  NEEDS_REGISTRATION: "はじめてのログインです。初回登録をしてください",
  ALREADY_REGISTERED: "初回登録は済んでいます。生年月日でログインしてください",
  LOCKED: "続けて間違えたため、一時的にログインできません",
};

const STATUS: Record<string, number> = {
  INVALID_INPUT: 400,
  INVALID_CREDENTIALS: 401,
  INVALID_BIRTH_DATE: 400,
  NEEDS_REGISTRATION: 409,
  ALREADY_REGISTERED: 409,
  LOCKED: 423,
};

/** 管理者は password、生徒・講師は birthDate を送る */
const LoginBody = z.object({
  code: z.string().trim(),
  password: z.string().max(200).optional(),
  birthDate: z.string().max(40).optional(),
});
/** 初回登録: ひらがなの名前で本人確認し、生年月日を登録する */
const RegisterBody = z.object({
  code: z.string().trim(),
  familyNameKana: z.string().max(100),
  givenNameKana: z.string().max(100),
  birthDate: z.string().max(40),
});

export const authRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    const respond = (reply: FastifyReply, result: AuthResult) => {
      if (result.ok) {
        reply.setCookie(SESSION_COOKIE, result.token, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          secure: ctx.secureCookie,
          maxAge: Math.floor(SESSION_TTL_MS / 1000),
        });
        return reply.send(toMe(result.user, ctx.mailConfigured));
      }
      const body: ApiError = { error: result.error, message: ERROR_MESSAGES[result.error] ?? "エラー" };
      if (result.error === "LOCKED") body.lockedUntil = result.lockedUntil.toISOString();
      return reply.code(STATUS[result.error] ?? 400).send(body);
    };

    app.post("/login", async (req, reply) => {
      const body = LoginBody.safeParse(req.body);
      if (!body.success) return respond(reply, { ok: false, error: "INVALID_INPUT" });
      return respond(reply, await login(ctx.db, ctx.clock, body.data));
    });

    app.post("/register", async (req, reply) => {
      const body = RegisterBody.safeParse(req.body);
      if (!body.success) return respond(reply, { ok: false, error: "INVALID_INPUT" });
      return respond(reply, await registerFirstTime(ctx.db, ctx.clock, body.data));
    });

    app.post("/logout", async (req, reply) => {
      const token = req.cookies[SESSION_COOKIE];
      if (token) await deleteSession(ctx.db, token);
      reply.clearCookie(SESSION_COOKIE, { path: "/" });
      return reply.send({ ok: true });
    });

    app.get("/me", async (req, reply) => {
      if (!req.currentUser) {
        return reply.code(401).send({ error: "UNAUTHORIZED", message: "ログインしてください" });
      }
      return reply.send(toMe(req.currentUser, ctx.mailConfigured));
    });
  };
