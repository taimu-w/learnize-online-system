import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import type { Db } from "./db.js";
import { systemClock, type Clock } from "./clock.js";
import type { User } from "../generated/prisma/client.js";
import { findSessionUser, SESSION_COOKIE } from "./auth/session.js";
import { authRoutes } from "./routes/auth.js";
import { adminUserRoutes } from "./routes/admin-users.js";
import { adminConfigRoutes } from "./routes/admin-config.js";
import { adminSubmissionRoutes, studentRoutes, teacherRoutes } from "./routes/submissions.js";
import { adminScheduleRoutes } from "./routes/admin-schedule.js";
import { lessonRoutes } from "./routes/lessons.js";
import { adminNotificationRoutes } from "./routes/admin-notifications.js";
import { noopNotifier, type Notifier } from "./notify/notifier.js";
import { notConfiguredMailer, type Mailer } from "./notify/mailer.js";
import type { Role } from "../shared/roles.js";

declare module "fastify" {
  interface FastifyRequest {
    currentUser: User | null;
  }
}

export interface AppOptions {
  db: Db;
  clock?: Clock;
  /** 本番で Cookie に Secure を付けるか */
  secureCookie?: boolean;
  /** ビルド済みの画面（dist/web）の場所。あれば配信する */
  webRoot?: string;
  logger?: boolean;
  /** 通知の窓口（省略時は何もしない） */
  notifier?: Notifier;
  /** メールの送信（Gmail）。省略時は送らない。テストメールの送信と、設定済みかの表示に使う */
  mailer?: Mailer;
}

export interface AppContext {
  db: Db;
  clock: Clock;
  secureCookie: boolean;
  notifier: Notifier;
  mailer: Mailer;
  mailConfigured: boolean;
}

/** ログインしていなければ 401、役割が違えば 403 にする */
export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.currentUser) {
      return reply.code(401).send({ error: "UNAUTHORIZED", message: "ログインしてください" });
    }
    if (roles.length > 0 && !roles.includes(req.currentUser.role)) {
      return reply.code(403).send({ error: "FORBIDDEN", message: "この操作はできません" });
    }
  };
}

/** 管理画面を使えるか: 初期設定用の管理アカウント、または管理者権限のある講師 */
export function canAdmin(user: { role: Role; isAdmin: boolean }): boolean {
  return user.role === "ADMIN" || (user.role === "TEACHER" && user.isAdmin);
}

/** 管理画面のAPI用。ログインしていなければ 401、管理者権限がなければ 403 */
export function requireAdmin() {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.currentUser) {
      return reply.code(401).send({ error: "UNAUTHORIZED", message: "ログインしてください" });
    }
    if (!canAdmin(req.currentUser)) {
      return reply.code(403).send({ error: "FORBIDDEN", message: "この操作はできません" });
    }
  };
}

export async function buildApp(opts: AppOptions) {
  const ctx: AppContext = {
    db: opts.db,
    clock: opts.clock ?? systemClock,
    secureCookie: opts.secureCookie ?? false,
    notifier: opts.notifier ?? noopNotifier,
    mailer: opts.mailer ?? notConfiguredMailer,
    mailConfigured: (opts.mailer ?? notConfiguredMailer).configured,
  };
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true });

  await app.register(cookie);
  app.decorateRequest("currentUser", null);

  // すべてのリクエストでセッションCookieから利用者を引く
  app.addHook("preHandler", async (req) => {
    const token = req.cookies[SESSION_COOKIE];
    req.currentUser = token ? await findSessionUser(ctx.db, token, ctx.clock) : null;
  });

  await app.register(authRoutes(ctx), { prefix: "/api/auth" });
  await app.register(adminUserRoutes(ctx), { prefix: "/api/admin" });
  await app.register(adminConfigRoutes(ctx), { prefix: "/api/admin" });
  await app.register(adminSubmissionRoutes(ctx), { prefix: "/api/admin" });
  await app.register(adminScheduleRoutes(ctx), { prefix: "/api/admin" });
  await app.register(teacherRoutes(ctx), { prefix: "/api/teacher" });
  await app.register(studentRoutes(ctx), { prefix: "/api/student" });
  await app.register(lessonRoutes(ctx), { prefix: "/api" });
  await app.register(adminNotificationRoutes(ctx), { prefix: "/api/admin" });

  app.get("/api/health", async () => ({ ok: true }));

  // 画面（SPA）の配信。/api 以外の不明なパスは index.html を返す
  if (opts.webRoot && existsSync(opts.webRoot)) {
    await app.register(fastifyStatic, { root: opts.webRoot });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) {
        return reply.code(404).send({ error: "NOT_FOUND", message: "見つかりません" });
      }
      return reply.sendFile("index.html");
    });
  }

  return app;
}
