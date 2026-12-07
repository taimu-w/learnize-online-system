import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import { AttendanceError, attendanceView, detailCsv, monthRange, setActualEnd, setAdminMinutes, summaryCsv } from "../attendance/service.js";
import type { AttendanceView } from "../../shared/attendance-types.js";

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日付は YYYY-MM-DD の形で指定してください");
const Period = z.object({ from: dateKey, to: dateKey });

function fail(reply: FastifyReply, e: unknown) {
  if (e instanceof AttendanceError) return reply.code(409).send({ error: "ATTENDANCE", message: e.message });
  if (e instanceof z.ZodError) return reply.code(400).send({ error: "INVALID_INPUT", message: e.issues[0]?.message ?? "入力が正しくありません" });
  throw e;
}

/** 講師: 自分の勤怠（月ごと）と、実際の終了時刻の入力 */
export const teacherAttendanceRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("TEACHER"));
    app.get("/attendance", async (req, reply): Promise<AttendanceView | void> => {
      try {
        const { month } = z.object({ month: z.string() }).parse(req.query);
        const { from, to } = monthRange(month);
        return await attendanceView(ctx.db, from, to, ctx.clock(), req.currentUser!.id);
      } catch (e) {
        return fail(reply, e);
      }
    });
    app.put("/attendance/:lessonId", async (req, reply) => {
      try {
        const { actualEnd } = z.object({ actualEnd: z.string().nullable() }).parse(req.body);
        await setActualEnd(ctx.db, req.currentUser!.id, (req.params as { lessonId: string }).lessonId, actualEnd, ctx.clock());
        return { ok: true };
      } catch (e) {
        return fail(reply, e);
      }
    });
  };

/** 塾長: 全講師の勤怠、修正（理由必須）、CSV出力 */
export const adminAttendanceRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("ADMIN"));
    app.get("/attendance", async (req, reply): Promise<AttendanceView | void> => {
      try {
        const { from, to } = Period.parse(req.query);
        return await attendanceView(ctx.db, from, to, ctx.clock());
      } catch (e) {
        return fail(reply, e);
      }
    });
    app.put("/attendance/:lessonId", async (req, reply) => {
      try {
        const { minutes, reason } = z.object({ minutes: z.number().int().nullable(), reason: z.string().default("") }).parse(req.body);
        await setAdminMinutes(ctx.db, (req.params as { lessonId: string }).lessonId, minutes, reason, ctx.clock());
        return { ok: true };
      } catch (e) {
        return fail(reply, e);
      }
    });
    /** CSV: type=detail（明細）/ summary（講師ごとの合計） */
    app.get("/attendance.csv", async (req, reply) => {
      try {
        const { from, to, type } = Period.extend({ type: z.enum(["detail", "summary"]) }).parse(req.query);
        const view = await attendanceView(ctx.db, from, to, ctx.clock());
        const name = `${type === "detail" ? "勤怠_明細" : "勤怠_合計"}_${from}_${to}.csv`;
        return reply
          .header("Content-Type", "text/csv; charset=utf-8")
          .header("Content-Disposition", `attachment; filename="attendance_${type}_${from}_${to}.csv"; filename*=UTF-8''${encodeURIComponent(name)}`)
          .send(type === "detail" ? detailCsv(view) : summaryCsv(view));
      } catch (e) {
        return fail(reply, e);
      }
    });
  };
