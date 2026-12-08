import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, notFound, parseInput, registerErrorHandler } from "../src/server/errors.js";
import { DailyError } from "../src/server/rtc/daily.js";
import { ScheduleError } from "../src/server/schedule/service.js";

/** 共通のエラーハンドラ: 機能ごとのエラーを決まった形で返す */
describe("エラーの返し方", () => {
  const app = Fastify();
  beforeAll(async () => {
    registerErrorHandler(app);
    await app.register(async (child) => {
      child.get("/app", async () => {
        throw new AppError("できません", 409, "SOMETHING");
      });
      child.get("/not-found", async () => {
        throw notFound();
      });
      child.get("/input", async (req) => parseInput(z.object({ n: z.coerce.number().int("数を入れてください") }), req.query));
      child.get("/schedule", async () => {
        throw new ScheduleError("重なっています", { errors: ["x"], warnings: [] });
      });
      child.get("/daily", async () => {
        throw new DailyError("Daily のルームの作成に失敗しました（500）: secret detail");
      });
      child.get("/boom", async () => {
        throw new Error("想定外");
      });
    });
  });
  afterAll(() => app.close());

  it("AppError はステータスとコード・メッセージで返す（プラグインの中でも）", async () => {
    const r = await app.inject({ method: "GET", url: "/app" });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: "SOMETHING", message: "できません" });
    expect((await app.inject({ method: "GET", url: "/not-found" })).json()).toEqual({ error: "NOT_FOUND", message: "見つかりません" });
  });

  it("入力の誤りは 400 で、スキーマに書いた説明を返す", async () => {
    const r = await app.inject({ method: "GET", url: "/input?n=1.5" });
    expect(r.statusCode).toBe(400);
    expect(r.json()).toEqual({ error: "BAD_REQUEST", message: "数を入れてください" });
    expect((await app.inject({ method: "GET", url: "/input?n=2" })).json()).toEqual({ n: 2 });
  });

  it("日程のエラーは確認の結果も返す", async () => {
    const r = await app.inject({ method: "GET", url: "/schedule" });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ error: "SCHEDULE", check: { errors: ["x"] } });
  });

  it("Daily のエラーは原因を画面に出さない", async () => {
    const r = await app.inject({ method: "GET", url: "/daily" });
    expect(r.statusCode).toBe(502);
    expect(r.json().error).toBe("DAILY");
    expect(r.json().message).not.toContain("secret");
  });

  it("想定外のエラーは 500", async () => {
    expect((await app.inject({ method: "GET", url: "/boom" })).statusCode).toBe(500);
  });
});
