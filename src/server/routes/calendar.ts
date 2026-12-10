/**
 * API: カレンダーの購読 URL（iCal）。仕様は docs/spec/15-calendar.md
 * - 自分の購読 URL の確認・発行・停止（/api/me/calendar、生徒・講師）
 * - 購読 URL の中身（/api/calendar/<秘密の文字列>.ics）。カレンダーのアプリが読みに来るので、ログインは不要
 */
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { notFound } from "../errors.js";
import { buildCalendarFeed, getMyCalendar, issueCalendarToken, stopCalendarFeed } from "../calendar/service.js";
import type { MyCalendarView } from "../../shared/calendar-types.js";

/** アプリの URL（予定の説明に載せる）。リクエストの宛先から作る（Render はプロキシの後ろなので trustProxy で https になる） */
const originOf = (req: FastifyRequest) => `${req.protocol}://${req.host}`;

export const myCalendarRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("STUDENT", "TEACHER"));
    app.get("/calendar", async (req): Promise<MyCalendarView> => getMyCalendar(ctx.db, req.currentUser!.id));
    app.post("/calendar", async (req): Promise<MyCalendarView> => issueCalendarToken(ctx.db, req.currentUser!.id));
    app.delete("/calendar", async (req): Promise<MyCalendarView> => stopCalendarFeed(ctx.db, req.currentUser!.id));
  };

export const calendarFeedRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Params: { file: string } }>("/:file", async (req, reply) => {
      const m = /^(.+)\.ics$/.exec(req.params.file);
      const body = m ? await buildCalendarFeed(ctx.db, m[1]!, ctx.clock(), originOf(req)) : null;
      if (body === null) throw notFound();
      return reply
        .header("content-type", "text/calendar; charset=utf-8")
        .header("content-disposition", 'inline; filename="calendar.ics"')
        .header("cache-control", "private, max-age=0")
        .send(body);
    });
  };
