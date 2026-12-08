/**
 * API のエラー応答の共通の形。
 * - AppError を投げると、共通のエラーハンドラが { error: code, message } と status で返す
 * - 各機能のエラー（LessonError など）は AppError を継承する
 * - 入力の確認は parseInput（zod）で行い、だめなら 400
 */
import type { FastifyError, FastifyInstance } from "fastify";
import type { z } from "zod";

/**
 * 画面に理由を伝えるエラー。サービスやルートで throw すると、共通のエラーハンドラ（registerErrorHandler）が
 * HTTP のステータス `status` と本文 `{ error: code, message }` で返す。
 * 機能ごとのエラー（LessonError など）はこれを継承し、ステータスとコードを決める。
 */
export class AppError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = new.target.name;
  }

  /** 画面に返す本文。追加の項目を返すエラーは上書きする */
  body(): Record<string, unknown> {
    return { error: this.code, message: this.message };
  }
}

/** 400: 入力が正しくない。コードは画面ごとに使い分けている（INVALID_INPUT / BAD_REQUEST）ので指定できる */
export const badRequest = (message: string, code = "BAD_REQUEST") => new AppError(message, 400, code);

/** 404: 見つからない */
export const notFound = (message = "見つかりません") => new AppError(message, 404, "NOT_FOUND");

/**
 * 入力（本文・クエリ）を zod で確かめる。合わなければ 400 の AppError を投げる。
 * message を省くと、最初の問題の説明（スキーマに書いた日本語）を返す。
 */
export function parseInput<S extends z.ZodType>(
  schema: S,
  value: unknown,
  opts: { message?: string; code?: string } = {},
): z.output<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw badRequest(opts.message ?? r.error.issues[0]?.message ?? "入力が正しくありません", opts.code);
}

/**
 * 共通のエラーハンドラ。AppError は決めたステータスと本文で返す。
 * それ以外（想定外のエラー・Fastify 自身のエラー）は Fastify の既定の扱い（多くは 500）に任せる。
 * ルートより先に登録する（後から登録したプラグインに引き継がれるため）。
 */
export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      // 5xx は外のサービス（Daily など）の失敗。原因を調べられるようログに残す
      if (err.status >= 500) req.log.warn({ err }, err.message);
      return reply.code(err.status).send(err.body());
    }
    throw err;
  });
}
