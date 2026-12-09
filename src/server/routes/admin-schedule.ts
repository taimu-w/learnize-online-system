/**
 * API（塾長）: 週の予定表、自動調整、授業の追加・変更・取消、週の確定（/api/admin/schedule・/api/admin/lessons）
 */
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import { badRequest, parseInput } from "../errors.js";
import { dateKeySchema } from "../schemas.js";
import { resolveWeek } from "../submission/context.js";
import { snapshot } from "../notify/notifier.js";
import { checkLesson, confirmWeek, createLesson, deleteLesson, getBoard, runAutoSchedule, updateLesson } from "../schedule/service.js";

const Week = dateKeySchema();
/** 塾長が追加・変更する授業（startAt・endAt は ISO の日時。endAt を省くと1枠分） */
const Draft = z.object({
  weekStart: Week,
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }).optional(),
  studentId: z.string().min(1),
  subjectId: z.string().min(1),
  teacherId: z.string().min(1),
});
const CheckBody = Draft.extend({ excludeId: z.string().optional() });
const WeekBody = z.object({ weekStart: Week });

type IdParams = { Params: { id: string } };
const invalid = (message: string) => badRequest(message, "INVALID_INPUT");
const iso = (s: string) => new Date(s).toISOString();
const draftOf = (value: unknown) => {
  const d = parseInput(Draft, value, { message: "入力が正しくありません", code: "INVALID_INPUT" });
  // 日時の書き方（タイムゾーンの付け方）をそろえる
  return { ...d, startAt: iso(d.startAt), endAt: d.endAt && iso(d.endAt) };
};

/** 塾長: 自動調整・修正・確定。確定後の追加・変更・取消は、生徒・講師に知らせる */
export const adminScheduleRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole("ADMIN"));
    /** 本文の weekStart（月曜）を確かめる */
    const weekOf = (value: unknown) => {
      const r = WeekBody.safeParse(value);
      if (!r.success || !resolveWeek(r.data.weekStart, ctx.clock())) throw invalid("週の指定が正しくありません");
      return r.data.weekStart;
    };

    app.get<{ Querystring: { week?: string } }>("/schedule", async (req) => {
      const w = resolveWeek(req.query.week, ctx.clock());
      if (!w) throw invalid("週の指定が正しくありません");
      return getBoard(ctx.db, w);
    });

    app.post("/schedule/run", async (req) => runAutoSchedule(ctx.db, weekOf(req.body)));

    app.post("/schedule/confirm", async (req) => {
      const r = await confirmWeek(ctx.db, weekOf(req.body));
      await ctx.notifier.notify({ type: "WEEK_CONFIRMED", weekId: r.weekId });
      return { confirmed: r.confirmed };
    });

    // 保存の前の確認（重なり・担当・提出との食い違い）。保存はしない
    app.post("/lessons/check", async (req) => {
      const { excludeId, ...draft } = parseInput(CheckBody, req.body, { message: "入力が正しくありません", code: "INVALID_INPUT" });
      return checkLesson(ctx.db, { ...draft, startAt: iso(draft.startAt), endAt: draft.endAt && iso(draft.endAt) }, excludeId);
    });

    app.post("/lessons", async (req) => {
      const r = await createLesson(ctx.db, draftOf(req.body));
      // 確定後の追加だけ知らせる（確定前は確定のときにまとめて知らせる）
      if (r.lesson.status === "CONFIRMED") await ctx.notifier.notify({ type: "LESSON_ADDED", lesson: snapshot(r.lesson) });
      return { id: r.id, warnings: r.warnings };
    });

    app.patch<IdParams>("/lessons/:id", async (req) => {
      const r = await updateLesson(ctx.db, req.params.id, draftOf(req.body));
      const changed =
        r.before.startAt.getTime() !== r.after.startAt.getTime() ||
        r.before.endAt.getTime() !== r.after.endAt.getTime() ||
        r.before.studentId !== r.after.studentId ||
        r.before.subjectId !== r.after.subjectId ||
        r.before.teacherId !== r.after.teacherId;
      if (r.after.status === "CONFIRMED" && changed) {
        await ctx.notifier.notify({ type: "LESSON_CHANGED", before: snapshot(r.before), after: snapshot(r.after) });
      }
      return { id: r.id, warnings: r.warnings };
    });

    app.delete<IdParams>("/lessons/:id", async (req) => {
      const lesson = await deleteLesson(ctx.db, req.params.id);
      if (lesson.status === "CONFIRMED") await ctx.notifier.notify({ type: "LESSON_CANCELLED", lesson: snapshot(lesson) });
      return { ok: true };
    });
  };
