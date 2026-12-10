/**
 * Fastify のアプリを組み立てる（プラグイン・認証・エラー処理・API の登録・画面の配信）。
 * テストでも同じものを使い、DB・通知・時刻などは opts で差し替える
 */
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
import { chatRoutes } from "./routes/chat.js";
import { adminAttendanceRoutes, teacherAttendanceRoutes } from "./routes/attendance.js";
import { adminLineRoutes, lineWebhookRoutes, myLineRoutes } from "./routes/line.js";
import { notConfiguredLine, type LineClient } from "./line/client.js";
import { meRoutes } from "./routes/me.js";
import multipart from "@fastify/multipart";
import websocket from "@fastify/websocket";
import { roomRoutes } from "./routes/rooms.js";
import { Hub } from "./realtime/hub.js";
import { stunOnly, type IceProvider } from "./rtc/ice.js";
import { dailyNotConfigured, type DailyProvider } from "./rtc/daily.js";
import { specialRoutes } from "./routes/special.js";
import { externalRoutes } from "./routes/external.js";
import { attachmentRoutes } from "./routes/attachments.js";
import { notConfiguredStore, type FileStore } from "./attachments/store.js";
import { reflectionRoutes } from "./routes/reflections.js";
import { questionRoutes } from "./routes/questions.js";
import { noopNotifier, type Notifier } from "./notify/notifier.js";
import { notConfiguredMailer, type Mailer } from "./notify/mailer.js";
import { canAdmin, type Role } from "../shared/roles.js";
export { canAdmin };
import { registerErrorHandler } from "./errors.js";
import { calendarFeedRoutes, myCalendarRoutes } from "./routes/calendar.js";

declare module "fastify" {
  interface FastifyRequest {
    currentUser: User | null;
  }
  interface FastifyInstance {
    hub: Hub;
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
  /** LINE 公式アカウント。省略時は連携しない（通知はメールだけ） */
  line?: LineClient;
  /** 添付の置き場所（Cloudflare R2）。省略時は添付を使わない */
  store?: FileStore;
  /** WebRTC の ICE サーバー（省略時は STUN だけ） */
  ice?: IceProvider;
  /** 特別授業の通話（Daily）。省略時は使わない（ルームは「準備中」） */
  daily?: DailyProvider;
  /** ログの出し先（リアルタイムの中継のエラー） */
  log?: (msg: string, err?: unknown) => void;
}

export interface AppContext {
  db: Db;
  clock: Clock;
  secureCookie: boolean;
  notifier: Notifier;
  mailer: Mailer;
  mailConfigured: boolean;
  line: LineClient;
  store: FileStore;
  ice: IceProvider;
  daily: DailyProvider;
  /** リアルタイムの中継（ルーム・自習室） */
  hub: Hub;
}

/**
 * ログインしていなければ 401、役割が違えば 403 にする。
 * 管理者の画面のAPIは requireAdmin()（管理者権限を持つ講師も通す）を使う
 */
export function requireRole(...roles: Exclude<Role, "ADMIN">[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.currentUser) {
      return reply.code(401).send({ error: "UNAUTHORIZED", message: "ログインしてください" });
    }
    if (roles.length > 0 && !(roles as Role[]).includes(req.currentUser.role)) {
      return reply.code(403).send({ error: "FORBIDDEN", message: "この操作はできません" });
    }
  };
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

/**
 * システムの設定の確認用（テストメール、LINE の設定の確認など）。4桁のシステム管理者だけ。
 * 管理者権限を持つ講師（塾長を含む）は 403
 */
export function requireSystemAdmin() {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.currentUser) {
      return reply.code(401).send({ error: "UNAUTHORIZED", message: "ログインしてください" });
    }
    if (req.currentUser.role !== "ADMIN") {
      return reply.code(403).send({ error: "FORBIDDEN", message: "システム管理者だけが使えます" });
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
    line: opts.line ?? notConfiguredLine,
    store: opts.store ?? notConfiguredStore,
    ice: opts.ice ?? stunOnly,
    daily: opts.daily ?? dailyNotConfigured,
    hub: null as unknown as Hub,
  };
  ctx.hub = new Hub(ctx.db, ctx.clock, ctx.ice.turnConfigured, opts.log);
  const app = Fastify({
    // カレンダーの購読 URL（秘密の文字列を含む）はログに残さない
    logger: opts.logger
      ? {
          serializers: {
            req: (req) => ({ method: req.method, url: (req.url ?? "").replace(/^\/api\/calendar\/[^/?]+/, "/api/calendar/***"), host: req.host, remoteAddress: req.ip }),
          },
        }
      : false,
    trustProxy: true,
  });

  await app.register(cookie);
  // 添付のファイル（1回に1つ。大きさの上限は管理画面の設定で、ルートの中で確かめる。ここは最大20MB）
  await app.register(multipart, { limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 5 } });
  // ルーム・自習室の合図（SDP は大きめなので 512KB まで）
  await app.register(websocket, { options: { maxPayload: 512 * 1024 } });
  app.decorateRequest("currentUser", null);
  // 機能ごとのエラー（AppError）を決まった形で返す。ルートより先に登録する
  registerErrorHandler(app);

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
  await app.register(chatRoutes(ctx), { prefix: "/api/chat" });
  await app.register(teacherAttendanceRoutes(ctx), { prefix: "/api/teacher" });
  await app.register(adminAttendanceRoutes(ctx), { prefix: "/api/admin" });
  await app.register(lineWebhookRoutes(ctx), { prefix: "/api/line" });
  await app.register(myLineRoutes(ctx), { prefix: "/api/line" });
  await app.register(adminLineRoutes(ctx), { prefix: "/api/admin" });
  await app.register(meRoutes(ctx), { prefix: "/api/me" });
  await app.register(myCalendarRoutes(ctx), { prefix: "/api/me" });
  await app.register(calendarFeedRoutes(ctx), { prefix: "/api/calendar" });
  await app.register(reflectionRoutes(ctx), { prefix: "/api" });
  await app.register(questionRoutes(ctx), { prefix: "/api" });
  await app.register(attachmentRoutes(ctx), { prefix: "/api" });
  await app.register(roomRoutes(ctx), { prefix: "/api" });
  await app.register(specialRoutes(ctx), { prefix: "/api" });
  await app.register(externalRoutes(ctx), { prefix: "/api" });
  app.decorate("hub", ctx.hub);
  app.addHook("onClose", async () => ctx.hub.stop());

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
