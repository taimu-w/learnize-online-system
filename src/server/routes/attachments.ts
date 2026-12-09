/**
 * API: 添付のアップロードと表示（期限付きの URL に転送）、管理者の使用量（/api/attachments）
 */
import type { FastifyPluginAsync } from "fastify";
import { requireAdmin, requireRole, type AppContext } from "../app.js";
import { getSettings } from "../admin/settings.js";
import { AppError, notFound } from "../errors.js";
import {
  AttachmentError,
  attachmentConfig,
  attachmentUsage,
  findViewable,
  saveUpload,
  SIGNED_URL_SECONDS,
} from "../attachments/service.js";
import type { AttachmentConfig, AttachmentDto, AttachmentUsage } from "../../shared/attachment-types.js";

const MB = 1024 * 1024;

/** 添付: 置く（生徒・講師。チャットでは管理者も）、見る（見てよい人だけ）、使用量（管理者） */
export const attachmentRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get("/attachments/config", { preHandler: requireRole() }, async (): Promise<AttachmentConfig> => attachmentConfig(ctx.db, ctx.store));

    app.get("/admin/attachments/usage", { preHandler: requireAdmin() }, async (): Promise<AttachmentUsage> =>
      attachmentUsage(ctx.db, ctx.store, ctx.clock()),
    );

    // ファイルを1つ置く（multipart の file 欄）。質問・回答・チャットの発言を送るときに、返した id を付ける
    app.post("/attachments", { preHandler: requireRole() }, async (req): Promise<AttachmentDto> => {
      if (!ctx.store.configured) throw new AttachmentError("添付の保存先が設定されていません", 503);
      const noFile = () => new AppError("ファイルを選んでください", 400, "BAD_REQUEST");
      if (!req.isMultipart()) throw noFile();
      const { attachmentMaxFileMB } = await getSettings(ctx.db);
      let file;
      let body: Buffer;
      try {
        file = await req.file({ limits: { fileSize: attachmentMaxFileMB * MB, files: 1 } });
        if (!file) throw noFile();
        body = await file.toBuffer();
      } catch (e) {
        if ((e as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") {
          throw new AttachmentError(`1つのファイルは${attachmentMaxFileMB}MBまでです`, 413);
        }
        throw e;
      }
      return saveUpload(ctx.db, ctx.store, { uploaderId: req.currentUser!.id, fileName: file.filename, body: new Uint8Array(body) }, ctx.clock());
    });

    // 見る: 見てよいか確かめてから、短い時間だけ使える R2 のURLに案内する
    app.get<{ Params: { id: string } }>("/attachments/:id", { preHandler: requireRole() }, async (req, reply) => {
      const a = await findViewable(ctx.db, req.currentUser!, req.params.id);
      if (!a) throw notFound();
      if (a.deletedAt) throw new AppError("保存期間が過ぎたため削除しました", 410, "GONE");
      const url = await ctx.store.signedUrl(a.storageKey, { fileName: a.fileName, contentType: a.contentType, expiresSec: SIGNED_URL_SECONDS });
      reply.header("Cache-Control", "private, no-store");
      return reply.redirect(url, 302);
    });
  };
