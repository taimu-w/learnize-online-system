/**
 * API: 特別授業（塾長の登録・変更・取消、生徒・講師の一覧・欠席・ルームの入退室）
 */
import type { FastifyPluginAsync } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { parseInput } from "../errors.js";
import {
  adminSpecials,
  cancelSpecial,
  createSpecial,
  deleteSpecial,
  joinSpecial,
  leaveSpecial,
  mySpecials,
  reportSpecialAbsence,
  SpecialInputSchema,
  specialHeartbeat,
  specialRoomView,
  updateSpecial,
} from "../special/service.js";
import { addDays, DATE_KEY_RE, toJst } from "../../shared/time.js";
import type { AdminSpecialView, MySpecialDto, SpecialJoinResult, SpecialRoomView } from "../../shared/special-types.js";

type IdParams = { Params: { id: string } };
type VisitParams = { Params: { visitId: string } };

/** 特別授業（登録は塾長。ルームは講師・対象の生徒・塾長） */
export const specialRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    // ── 塾長 ──
    // 一覧の期間: 省略時は1週間前から60日分
    app.get<{ Querystring: { from?: string; to?: string } }>(
      "/admin/specials",
      { preHandler: requireRole("ADMIN") },
      async (req): Promise<AdminSpecialView> => {
        const now = ctx.clock();
        const q = req.query;
        const from = q.from && DATE_KEY_RE.test(q.from) ? q.from : addDays(toJst(now).dateKey, -7);
        const to = q.to && DATE_KEY_RE.test(q.to) && q.to >= from ? q.to : addDays(from, 60);
        return adminSpecials(ctx.db, ctx.daily, from, to, now);
      },
    );
    app.post("/admin/specials", { preHandler: requireRole("ADMIN") }, async (req) => {
      const l = await createSpecial(ctx.db, parseInput(SpecialInputSchema, req.body));
      await ctx.notifier.notify({ type: "SPECIAL_LESSON", kind: "ADDED", specialLessonId: l.id });
      return { id: l.id };
    });
    app.put<IdParams>("/admin/specials/:id", { preHandler: requireRole("ADMIN") }, async (req) => {
      const id = req.params.id;
      const r = await updateSpecial(ctx.db, id, parseInput(SpecialInputSchema, req.body));
      await ctx.notifier.notify({ type: "SPECIAL_LESSON", kind: "CHANGED", specialLessonId: id, ...r });
      return { ok: true };
    });
    app.post<IdParams>("/admin/specials/:id/cancel", { preHandler: requireRole("ADMIN") }, async (req) => {
      const id = req.params.id;
      await cancelSpecial(ctx.db, id, ctx.clock());
      await ctx.notifier.notify({ type: "SPECIAL_LESSON", kind: "CANCELLED", specialLessonId: id });
      return { ok: true };
    });
    app.delete<IdParams>("/admin/specials/:id", { preHandler: requireRole("ADMIN") }, async (req) => {
      await deleteSpecial(ctx.db, req.params.id);
      return { ok: true };
    });

    // ── 生徒・講師 ──
    app.get("/specials/mine", { preHandler: requireRole("STUDENT", "TEACHER") }, async (req): Promise<{ lessons: MySpecialDto[] }> => ({
      lessons: await mySpecials(ctx.db, req.currentUser!, ctx.clock()),
    }));
    app.post<IdParams>("/specials/:id/absence", { preHandler: requireRole("STUDENT") }, async (req) => {
      const id = req.params.id;
      const now = ctx.clock();
      const { late } = await reportSpecialAbsence(ctx.db, req.currentUser!.id, id, now);
      await ctx.notifier.notify({ type: "SPECIAL_ABSENCE", specialLessonId: id, studentId: req.currentUser!.id, reportedAt: now, late });
      return { ok: true, late };
    });

    // ── ルーム（Daily） ──
    app.get<IdParams>("/specials/:id/room", { preHandler: requireRole() }, async (req): Promise<SpecialRoomView> =>
      specialRoomView(ctx.db, ctx.daily, req.currentUser!, req.params.id, ctx.clock()),
    );
    app.post<IdParams>("/specials/:id/join", { preHandler: requireRole() }, async (req): Promise<SpecialJoinResult> =>
      joinSpecial(ctx.db, ctx.daily, req.currentUser!, req.params.id, ctx.clock()),
    );
    // ルームの画面からの「まだいます」の合図（途絶えたら退室とみなす）
    app.post<VisitParams>("/specials/visits/:visitId/heartbeat", { preHandler: requireRole() }, async (req) => ({
      ok: await specialHeartbeat(ctx.db, req.currentUser!.id, req.params.visitId, ctx.clock()),
    }));
    // 画面を閉じたとき（sendBeacon）にも呼ばれる
    app.post<VisitParams>("/specials/visits/:visitId/leave", { preHandler: requireRole() }, async (req) => {
      await leaveSpecial(ctx.db, req.currentUser!.id, req.params.visitId, ctx.clock());
      return { ok: true };
    });
  };
