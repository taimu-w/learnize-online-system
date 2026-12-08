import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { requireRole, type AppContext } from "../app.js";
import { adminRooms, lessonRoomView, myOpenRooms, RoomError } from "../rooms/service.js";
import { getSpaceSettings, SpaceSettingsSchema, updateSpaceSettings } from "../space/settings.js";
import { studyRoomStatus } from "../space/hours.js";
import { avatarOf, AvatarInput, saveAvatar } from "../space/avatar.js";
import { parseClientMsg } from "../realtime/protocol.js";
import type { AdminRoomsView, AvatarDto, IceServersView, LessonRoomView, SpaceSettingsDto, StudySpaceView } from "../../shared/room-types.js";
import { toJst } from "../../shared/time.js";
import type { ServerMsg } from "../../shared/realtime-types.js";

function sendError(reply: FastifyReply, e: unknown) {
  if (e instanceof RoomError) return reply.code(e.status).send({ error: "ROOM", message: e.message });
  throw e;
}

const badRequest = (reply: FastifyReply, message = "入力が正しくありません") => reply.code(400).send({ error: "BAD_REQUEST", message });

/** ルーム・自習室・アバター（ログインしている全員） */
export const roomRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get("/rtc/ice", { preHandler: requireRole() }, async (): Promise<IceServersView> => ctx.ice.get());

    app.get("/rooms/lessons/:id", { preHandler: requireRole() }, async (req, reply): Promise<LessonRoomView | void> => {
      try {
        return await lessonRoomView(ctx.db, req.currentUser!, (req.params as { id: string }).id, ctx.clock(), ctx.hub.insideOf, (id, t, s) => ctx.hub.flowFor(id, t, s));
      } catch (e) {
        return sendError(reply, e);
      }
    });

    app.get("/rooms/mine", { preHandler: requireRole("STUDENT", "TEACHER") }, async (req) => ({
      rooms: await myOpenRooms(ctx.db, req.currentUser!, ctx.clock()),
    }));

    app.get("/study", { preHandler: requireRole() }, async (req): Promise<StudySpaceView> => {
      const now = ctx.clock();
      const s = await getSpaceSettings(ctx.db);
      const st = studyRoomStatus(s.studyRoomHours, now);
      const doors = await myOpenRooms(ctx.db, req.currentUser!, now, 15);
      return {
        open: st.open,
        closesAt: st.closesAt?.toISOString() ?? null,
        nextOpensAt: st.nextOpensAt?.toISOString() ?? null,
        hours: s.studyRoomHours,
        maxTalkers: s.studyRoomMaxTalkers,
        people: ctx.hub.studyPeople().length,
        avatar: await avatarOf(ctx.db, req.currentUser!),
        doors: doors.map(({ lessonId, label, startAt, state }) => ({ lessonId, label, startAt, state })),
      };
    });

    app.get("/me/avatar", { preHandler: requireRole() }, async (req): Promise<AvatarDto> => avatarOf(ctx.db, req.currentUser!));
    app.put("/me/avatar", { preHandler: requireRole() }, async (req, reply) => {
      const body = AvatarInput.safeParse(req.body);
      if (!body.success) return badRequest(reply, body.error.issues[0]?.message);
      await saveAvatar(ctx.db, req.currentUser!.id, body.data);
      return avatarOf(ctx.db, req.currentUser!);
    });

    // ── 塾長 ──
    app.get("/admin/rooms", { preHandler: requireRole("ADMIN") }, async (req): Promise<AdminRoomsView> => {
      const now = ctx.clock();
      const q = (req.query as { date?: string }).date;
      const date = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : toJst(now).dateKey;
      const s = await getSpaceSettings(ctx.db);
      const st = studyRoomStatus(s.studyRoomHours, now);
      return {
        date,
        rooms: await adminRooms(ctx.db, date, now, ctx.hub.insideOf),
        studyRoom: {
          open: st.open,
          closesAt: st.closesAt?.toISOString() ?? null,
          nextOpensAt: st.nextOpensAt?.toISOString() ?? null,
          people: ctx.hub.studyPeople(),
        },
        turnConfigured: ctx.ice.turnConfigured,
      };
    });

    app.get("/admin/space-settings", { preHandler: requireRole("ADMIN") }, async (): Promise<SpaceSettingsDto> => getSpaceSettings(ctx.db));
    app.put("/admin/space-settings", { preHandler: requireRole("ADMIN") }, async (req, reply) => {
      const body = SpaceSettingsSchema.safeParse(req.body);
      if (!body.success) return badRequest(reply, body.error.issues[0]?.message);
      return updateSpaceSettings(ctx.db, body.data);
    });

    // ── リアルタイム（WebSocket） ──
    app.get("/ws", { websocket: true }, (socket, req) => {
      const user = req.currentUser;
      // ほかのサイトから開かれた接続は断る（Cookie を使われないように）
      const origin = req.headers.origin;
      let sameOrigin = true;
      if (origin) {
        try {
          sameOrigin = new URL(origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
      }
      if (!user || !sameOrigin) {
        socket.send(JSON.stringify({ t: "error", code: "UNAUTHORIZED", message: "ログインしてください" } satisfies ServerMsg));
        socket.close(4401, "unauthorized");
        return;
      }
      const client = ctx.hub.createClient(
        user,
        (msg) => {
          if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
        },
        () => socket.close(1000, "bye"),
      );
      // 接続が切れていないか確かめる（途中の機械に切られないように、30秒ごとに ping）
      let alive = true;
      socket.on("pong", () => (alive = true));
      const pinger = setInterval(() => {
        if (!alive) {
          socket.terminate();
          return;
        }
        alive = false;
        socket.ping();
      }, 30_000);
      socket.on("message", (data, isBinary) => {
        if (isBinary) return;
        const msg = parseClientMsg(data.toString());
        if (!msg) {
          client.send({ t: "error", code: "BAD_MESSAGE", message: "メッセージの形が正しくありません" });
          return;
        }
        void ctx.hub.receive(client, msg);
      });
      socket.on("close", () => {
        clearInterval(pinger);
        void ctx.hub.disconnect(client);
      });
    });
  };
