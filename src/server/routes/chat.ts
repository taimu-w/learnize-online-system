import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import { AttachmentError } from "../attachments/service.js";
import {
  ChatError,
  contacts,
  createGroup,
  deleteGroup,
  deleteMessage,
  editMessage,
  listRooms,
  openDirect,
  postMessage,
  roomView,
  unreadTotal,
  updateGroup,
} from "../chat/service.js";
import type { ChatContactsView, ChatRoomsView, ChatRoomView } from "../../shared/chat-types.js";

const BodyInput = z.object({ body: z.string().max(20_000) });
const PostInput = BodyInput.extend({ attachmentIds: z.array(z.string()).max(20).default([]) });
const GroupInput = z.object({ name: z.string().max(200), memberIds: z.array(z.string()).max(500) });

function sendError(reply: FastifyReply, e: unknown) {
  if (e instanceof ChatError) return reply.code(e.status).send({ error: "CHAT", message: e.message });
  if (e instanceof AttachmentError) return reply.code(e.status).send({ error: "ATTACHMENT", message: e.message });
  throw e;
}

const badRequest = (reply: FastifyReply) => reply.code(400).send({ error: "BAD_REQUEST", message: "入力が正しくありません" });

/** チャット（生徒・講師・塾長の全員） */
export const chatRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.addHook("preHandler", requireRole());

    app.get("/rooms", async (req): Promise<ChatRoomsView> => {
      const all = (req.query as { all?: string }).all === "1";
      return { rooms: await listRooms(ctx.db, req.currentUser!, { all }) };
    });

    app.get("/unread", async (req) => ({ count: await unreadTotal(ctx.db, req.currentUser!.id) }));

    app.get("/contacts", async (req): Promise<ChatContactsView> => ({ people: await contacts(ctx.db, req.currentUser!) }));

    app.post("/direct", async (req, reply) => {
      const body = z.object({ userId: z.string() }).safeParse(req.body);
      if (!body.success) return badRequest(reply);
      try {
        return { roomId: await openDirect(ctx.db, req.currentUser!, body.data.userId, ctx.clock()) };
      } catch (e) {
        return sendError(reply, e);
      }
    });

    app.get("/rooms/:id", async (req, reply): Promise<ChatRoomView | void> => {
      const { id } = req.params as { id: string };
      const { before } = req.query as { before?: string };
      try {
        return await roomView(ctx.db, req.currentUser!, id, ctx.clock(), before);
      } catch (e) {
        return sendError(reply, e);
      }
    });

    app.post("/rooms/:id/messages", async (req, reply) => {
      const body = PostInput.safeParse(req.body);
      if (!body.success) return badRequest(reply);
      try {
        const m = await postMessage(ctx.db, req.currentUser!, (req.params as { id: string }).id, body.data.body, ctx.clock(), body.data.attachmentIds);
        return { id: m.id };
      } catch (e) {
        return sendError(reply, e);
      }
    });

    app.patch("/messages/:id", async (req, reply) => {
      const body = BodyInput.safeParse(req.body);
      if (!body.success) return badRequest(reply);
      try {
        await editMessage(ctx.db, req.currentUser!, (req.params as { id: string }).id, body.data.body, ctx.clock());
        return { ok: true };
      } catch (e) {
        return sendError(reply, e);
      }
    });

    app.delete("/messages/:id", async (req, reply) => {
      try {
        await deleteMessage(ctx.db, req.currentUser!, (req.params as { id: string }).id, ctx.clock());
        return { ok: true };
      } catch (e) {
        return sendError(reply, e);
      }
    });

    // ── グループ（塾長だけ） ──
    app.post("/groups", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const body = GroupInput.safeParse(req.body);
      if (!body.success) return badRequest(reply);
      try {
        return { roomId: await createGroup(ctx.db, req.currentUser!, body.data, ctx.clock()) };
      } catch (e) {
        return sendError(reply, e);
      }
    });

    app.put("/groups/:id", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const body = GroupInput.safeParse(req.body);
      if (!body.success) return badRequest(reply);
      try {
        await updateGroup(ctx.db, (req.params as { id: string }).id, body.data, ctx.clock());
        return { ok: true };
      } catch (e) {
        return sendError(reply, e);
      }
    });

    app.delete("/groups/:id", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      try {
        await deleteGroup(ctx.db, (req.params as { id: string }).id);
        return { ok: true };
      } catch (e) {
        return sendError(reply, e);
      }
    });
  };
