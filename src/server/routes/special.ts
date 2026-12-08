import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { RoomError } from "../rooms/service.js";
import { DailyError } from "../rtc/daily.js";
import {
  adminSpecials,
  cancelSpecial,
  createSpecial,
  deleteSpecial,
  joinSpecial,
  leaveSpecial,
  mySpecials,
  reportSpecialAbsence,
  SpecialError,
  SpecialInputSchema,
  specialHeartbeat,
  specialRoomView,
  updateSpecial,
} from "../special/service.js";
import { addDays, toJst } from "../../shared/time.js";
import type { AdminSpecialView, MySpecialDto, SpecialJoinResult, SpecialRoomView } from "../../shared/special-types.js";

function sendError(reply: FastifyReply, e: unknown) {
  if (e instanceof RoomError) return reply.code(e.status).send({ error: "ROOM", message: e.message });
  if (e instanceof SpecialError) return reply.code(409).send({ error: "SPECIAL", message: e.message });
  if (e instanceof DailyError) return reply.code(502).send({ error: "DAILY", message: "ビデオ通話（Daily）の準備に失敗しました。少し待ってからもう一度入ってください" });
  throw e;
}
const badRequest = (reply: FastifyReply, message = "入力が正しくありません") => reply.code(400).send({ error: "BAD_REQUEST", message });
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 特別授業（登録は塾長。ルームは講師・対象の生徒・塾長） */
export const specialRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    // ── 塾長 ──
    app.get("/admin/specials", { preHandler: requireRole("ADMIN") }, async (req): Promise<AdminSpecialView> => {
      const now = ctx.clock();
      const q = req.query as { from?: string; to?: string };
      const today = toJst(now).dateKey;
      const from = q.from && DATE.test(q.from) ? q.from : addDays(today, -7);
      const to = q.to && DATE.test(q.to) && q.to >= from ? q.to : addDays(from, 60);
      return adminSpecials(ctx.db, ctx.daily, from, to, now);
    });
    app.post("/admin/specials", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const body = SpecialInputSchema.safeParse(req.body);
      if (!body.success) return badRequest(reply, body.error.issues[0]?.message);
      try {
        const l = await createSpecial(ctx.db, body.data);
        await ctx.notifier.notify({ type: "SPECIAL_LESSON", kind: "ADDED", specialLessonId: l.id });
        return { id: l.id };
      } catch (e) {
        return sendError(reply, e);
      }
    });
    app.put("/admin/specials/:id", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const id = (req.params as { id: string }).id;
      const body = SpecialInputSchema.safeParse(req.body);
      if (!body.success) return badRequest(reply, body.error.issues[0]?.message);
      try {
        const r = await updateSpecial(ctx.db, id, body.data);
        await ctx.notifier.notify({ type: "SPECIAL_LESSON", kind: "CHANGED", specialLessonId: id, ...r });
        return { ok: true };
      } catch (e) {
        return sendError(reply, e);
      }
    });
    app.post("/admin/specials/:id/cancel", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const id = (req.params as { id: string }).id;
      try {
        await cancelSpecial(ctx.db, id, ctx.clock());
        await ctx.notifier.notify({ type: "SPECIAL_LESSON", kind: "CANCELLED", specialLessonId: id });
        return { ok: true };
      } catch (e) {
        return sendError(reply, e);
      }
    });
    app.delete("/admin/specials/:id", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      try {
        await deleteSpecial(ctx.db, (req.params as { id: string }).id);
        return { ok: true };
      } catch (e) {
        return sendError(reply, e);
      }
    });

    // ── 生徒・講師 ──
    app.get("/specials/mine", { preHandler: requireRole("STUDENT", "TEACHER") }, async (req): Promise<{ lessons: MySpecialDto[] }> => ({
      lessons: await mySpecials(ctx.db, req.currentUser!, ctx.clock()),
    }));
    app.post("/specials/:id/absence", { preHandler: requireRole("STUDENT") }, async (req, reply) => {
      const id = (req.params as { id: string }).id;
      const now = ctx.clock();
      try {
        const { late } = await reportSpecialAbsence(ctx.db, req.currentUser!.id, id, now);
        await ctx.notifier.notify({ type: "SPECIAL_ABSENCE", specialLessonId: id, studentId: req.currentUser!.id, reportedAt: now, late });
        return { ok: true, late };
      } catch (e) {
        return sendError(reply, e);
      }
    });

    // ── ルーム ──
    app.get("/specials/:id/room", { preHandler: requireRole() }, async (req, reply): Promise<SpecialRoomView | void> => {
      try {
        return await specialRoomView(ctx.db, ctx.daily, req.currentUser!, (req.params as { id: string }).id, ctx.clock());
      } catch (e) {
        return sendError(reply, e);
      }
    });
    app.post("/specials/:id/join", { preHandler: requireRole() }, async (req, reply): Promise<SpecialJoinResult | void> => {
      try {
        return await joinSpecial(ctx.db, ctx.daily, req.currentUser!, (req.params as { id: string }).id, ctx.clock());
      } catch (e) {
        return sendError(reply, e);
      }
    });
    app.post("/specials/visits/:visitId/heartbeat", { preHandler: requireRole() }, async (req) => ({
      ok: await specialHeartbeat(ctx.db, req.currentUser!.id, (req.params as { visitId: string }).visitId, ctx.clock()),
    }));
    // 画面を閉じたとき（sendBeacon）にも呼ばれる
    app.post("/specials/visits/:visitId/leave", { preHandler: requireRole() }, async (req) => {
      await leaveSpecial(ctx.db, req.currentUser!.id, (req.params as { visitId: string }).visitId, ctx.clock());
      return { ok: true };
    });
  };
