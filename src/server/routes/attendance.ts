/**
 * API: 勤怠。講師は自分の月の勤怠（/api/teacher/attendance）、管理者は一覧・修正・CSV（/api/admin/attendance）
 */
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireAdmin, requireRole, type AppContext } from "../app.js";
import { parseInput } from "../errors.js";
import { attendanceView, monthRange, setAdminMinutes } from "../attendance/service.js";
import { detailCsv, summaryCsv } from "../attendance/csv.js";
import type { AttendanceView } from "../../shared/attendance-types.js";
import { DATE_KEY_RE } from "../../shared/time.js";

const dateKey = z.string().regex(DATE_KEY_RE, "日付は YYYY-MM-DD の形で指定してください");
const Period = z.object({ from: dateKey, to: dateKey });
const AdminEdit = z.object({ minutes: z.number().int().nullable(), reason: z.string().default("") });
const CsvQuery = Period.extend({ type: z.enum(["detail", "summary"]) });
const input = <S extends z.ZodType>(schema: S, value: unknown) => parseInput(schema, value, { code: "INVALID_INPUT" });

/** 講師: 自分の勤怠（月ごと）を見る。延長時間は振り返りで入れる */
export const teacherAttendanceRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("TEACHER"));
    app.get("/attendance", async (req): Promise<AttendanceView> => {
      const { month } = input(z.object({ month: z.string() }), req.query);
      const { from, to } = monthRange(month);
      return attendanceView(ctx.db, from, to, ctx.clock(), req.currentUser!.id);
    });
  };

/** 管理者: 全講師の勤怠、修正（理由必須）、CSV出力 */
export const adminAttendanceRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireAdmin());
    app.get("/attendance", async (req): Promise<AttendanceView> => {
      const { from, to } = input(Period, req.query);
      return attendanceView(ctx.db, from, to, ctx.clock());
    });

    app.put<{ Params: { lessonId: string } }>("/attendance/:lessonId", async (req) => {
      const { minutes, reason } = input(AdminEdit, req.body);
      await setAdminMinutes(ctx.db, req.params.lessonId, minutes, reason, ctx.clock());
      return { ok: true };
    });

    /** CSV: type=detail（明細）/ summary（講師ごとの合計） */
    app.get("/attendance.csv", async (req, reply) => {
      const { from, to, type } = input(CsvQuery, req.query);
      const view = await attendanceView(ctx.db, from, to, ctx.clock());
      const name = `${type === "detail" ? "勤怠_明細" : "勤怠_合計"}_${from}_${to}.csv`;
      return reply
        .header("Content-Type", "text/csv; charset=utf-8")
        .header("Content-Disposition", `attachment; filename="attendance_${type}_${from}_${to}.csv"; filename*=UTF-8''${encodeURIComponent(name)}`)
        .send(type === "detail" ? detailCsv(view) : summaryCsv(view));
    });
  };
