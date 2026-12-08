/**
 * API: チャット（/api/chat）
 */
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { requireRole, type AppContext } from "../app.js";
import { parseInput } from "../errors.js";
import {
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
const DirectInput = z.object({ userId: z.string() });

/** 本文の形が違うときは、どの項目かは出さずに同じ案内を返す */
const input = <S extends z.ZodType>(schema: S, value: unknown) => parseInput(schema, value, { message: "入力が正しくありません" });

type IdParams = { Params: { id: string } };

/** チャット（生徒・講師・塾長の全員）。グループの作成・変更・削除は塾長だけ */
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

    app.post("/direct", async (req) => {
      const { userId } = input(DirectInput, req.body);
      return { roomId: await openDirect(ctx.db, req.currentUser!, userId, ctx.clock()) };
    });

    app.get<IdParams & { Querystring: { before?: string } }>("/rooms/:id", async (req): Promise<ChatRoomView> =>
      roomView(ctx.db, req.currentUser!, req.params.id, ctx.clock(), req.query.before),
    );

    app.post<IdParams>("/rooms/:id/messages", async (req) => {
      const body = input(PostInput, req.body);
      const m = await postMessage(ctx.db, req.currentUser!, req.params.id, body.body, ctx.clock(), body.attachmentIds);
      return { id: m.id };
    });

    app.patch<IdParams>("/messages/:id", async (req) => {
      const body = input(BodyInput, req.body);
      await editMessage(ctx.db, req.currentUser!, req.params.id, body.body, ctx.clock());
      return { ok: true };
    });

    app.delete<IdParams>("/messages/:id", async (req) => {
      await deleteMessage(ctx.db, req.currentUser!, req.params.id, ctx.clock());
      return { ok: true };
    });

    // ── グループ（塾長だけ） ──
    app.post("/groups", { preHandler: requireRole("ADMIN") }, async (req) => {
      const body = input(GroupInput, req.body);
      return { roomId: await createGroup(ctx.db, req.currentUser!, body, ctx.clock()) };
    });

    app.put<IdParams>("/groups/:id", { preHandler: requireRole("ADMIN") }, async (req) => {
      await updateGroup(ctx.db, req.params.id, input(GroupInput, req.body), ctx.clock());
      return { ok: true };
    });

    app.delete<IdParams>("/groups/:id", { preHandler: requireRole("ADMIN") }, async (req) => {
      await deleteGroup(ctx.db, req.params.id);
      return { ok: true };
    });
  };
