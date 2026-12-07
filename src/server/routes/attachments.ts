import type { FastifyPluginAsync } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { getSettings } from "../admin/settings.js";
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

/** 添付: 置く（生徒・講師）、見る（見てよい人だけ）、使用量（塾長） */
export const attachmentRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get("/attachments/config", { preHandler: requireRole() }, async (): Promise<AttachmentConfig> => attachmentConfig(ctx.db, ctx.store));

    app.get("/admin/attachments/usage", { preHandler: requireRole("ADMIN") }, async (): Promise<AttachmentUsage> =>
      attachmentUsage(ctx.db, ctx.store, ctx.clock()),
    );

    // ファイルを1つ置く（multipart の file 欄）。質問・回答を送るときに、返した id を付ける
    app.post("/attachments", { preHandler: requireRole("STUDENT", "TEACHER") }, async (req, reply): Promise<AttachmentDto | void> => {
      if (!ctx.store.configured) return reply.code(503).send({ error: "ATTACHMENT", message: "添付の保存先が設定されていません" });
      if (!req.isMultipart()) return reply.code(400).send({ error: "BAD_REQUEST", message: "ファイルを選んでください" });
      const { attachmentMaxFileMB } = await getSettings(ctx.db);
      const tooLarge = () => reply.code(413).send({ error: "ATTACHMENT", message: `1つのファイルは${attachmentMaxFileMB}MBまでです` });
      let file;
      let body: Buffer;
      try {
        file = await req.file({ limits: { fileSize: attachmentMaxFileMB * MB, files: 1 } });
        if (!file) return reply.code(400).send({ error: "BAD_REQUEST", message: "ファイルを選んでください" });
        body = await file.toBuffer();
      } catch (e) {
        if ((e as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") return tooLarge();
        throw e;
      }
      try {
        return await saveUpload(ctx.db, ctx.store, { uploaderId: req.currentUser!.id, fileName: file.filename, body: new Uint8Array(body) }, ctx.clock());
      } catch (e) {
        if (e instanceof AttachmentError) return reply.code(e.status).send({ error: "ATTACHMENT", message: e.message });
        throw e;
      }
    });

    // 見る: 見てよいか確かめてから、短い時間だけ使える R2 のURLに案内する
    app.get("/attachments/:id", { preHandler: requireRole() }, async (req, reply) => {
      const a = await findViewable(ctx.db, req.currentUser!, (req.params as { id: string }).id);
      if (!a) return reply.code(404).send({ error: "NOT_FOUND", message: "見つかりません" });
      if (a.deletedAt) return reply.code(410).send({ error: "GONE", message: "保存期間が過ぎたため削除しました" });
      const url = await ctx.store.signedUrl(a.storageKey, { fileName: a.fileName, contentType: a.contentType, expiresSec: SIGNED_URL_SECONDS });
      reply.header("Cache-Control", "private, no-store");
      return reply.redirect(url, 302);
    });
  };
