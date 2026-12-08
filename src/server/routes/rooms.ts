/**
 * API: ルーム・自習室（/api/rooms・/api/study・/api/rtc/ice）と、WebSocket（/api/ws）
 */
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import type { WebSocket } from "@fastify/websocket";
import { requireRole, type AppContext } from "../app.js";
import { parseInput } from "../errors.js";
import { adminRooms, lessonRoomView, myOpenRooms } from "../rooms/service.js";
import { getSpaceSettings, SpaceSettingsSchema, updateSpaceSettings } from "../space/settings.js";
import { studyRoomStatus, studyRoomStatusDto } from "../space/hours.js";
import { avatarOf, AvatarInput, saveAvatar } from "../space/avatar.js";
import { parseClientMsg } from "../realtime/protocol.js";
import type { AdminRoomsView, AvatarDto, IceServersView, LessonRoomView, SpaceSettingsDto, StudySpaceView } from "../../shared/room-types.js";
import { DATE_KEY_RE, toJst } from "../../shared/time.js";
import type { ServerMsg } from "../../shared/realtime-types.js";

/** WebSocket の生存確認（途中の機械に切られないように ping を送る間隔） */
const PING_INTERVAL_MS = 30_000;

/** WebSocket を開いたページが同じサイトか（ほかのサイトからログイン中の Cookie を使われないように） */
function isSameOrigin(req: FastifyRequest): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/** ルーム・自習室・アバター（ログインしている全員）と、塾長のルームの状況・設定 */
export const roomRoutes =
  (ctx: AppContext): FastifyPluginAsync =>
  async (app) => {
    app.get("/rtc/ice", { preHandler: requireRole() }, async (): Promise<IceServersView> => ctx.ice.get());

    app.get<{ Params: { id: string } }>("/rooms/lessons/:id", { preHandler: requireRole() }, async (req): Promise<LessonRoomView> =>
      lessonRoomView(ctx.db, req.currentUser!, req.params.id, ctx.clock(), ctx.hub.insideOf, (id, t, s) => ctx.hub.flowFor(id, t, s)),
    );

    app.get("/rooms/mine", { preHandler: requireRole("STUDENT", "TEACHER") }, async (req) => ({
      rooms: await myOpenRooms(ctx.db, req.currentUser!, ctx.clock()),
    }));

    app.get("/study", { preHandler: requireRole() }, async (req): Promise<StudySpaceView> => {
      const now = ctx.clock();
      const s = await getSpaceSettings(ctx.db);
      // 自習室に出す扉: 15分後までに入れるようになる自分の授業
      const doors = await myOpenRooms(ctx.db, req.currentUser!, now, 15);
      return {
        ...studyRoomStatusDto(studyRoomStatus(s.studyRoomHours, now)),
        hours: s.studyRoomHours,
        maxTalkers: s.studyRoomMaxTalkers,
        people: ctx.hub.studyPeople().length,
        avatar: await avatarOf(ctx.db, req.currentUser!),
        doors: doors.map(({ lessonId, label, startAt, state }) => ({ lessonId, label, startAt, state })),
      };
    });

    app.get("/me/avatar", { preHandler: requireRole() }, async (req): Promise<AvatarDto> => avatarOf(ctx.db, req.currentUser!));
    app.put("/me/avatar", { preHandler: requireRole() }, async (req) => {
      await saveAvatar(ctx.db, req.currentUser!.id, parseInput(AvatarInput, req.body));
      return avatarOf(ctx.db, req.currentUser!);
    });

    // ── 塾長 ──
    app.get<{ Querystring: { date?: string } }>("/admin/rooms", { preHandler: requireRole("ADMIN") }, async (req): Promise<AdminRoomsView> => {
      const now = ctx.clock();
      const q = req.query.date;
      const date = q && DATE_KEY_RE.test(q) ? q : toJst(now).dateKey;
      const s = await getSpaceSettings(ctx.db);
      return {
        date,
        rooms: await adminRooms(ctx.db, date, now, ctx.hub.insideOf),
        studyRoom: { ...studyRoomStatusDto(studyRoomStatus(s.studyRoomHours, now)), people: ctx.hub.studyPeople() },
        turnConfigured: ctx.ice.turnConfigured,
      };
    });

    app.get("/admin/space-settings", { preHandler: requireRole("ADMIN") }, async (): Promise<SpaceSettingsDto> => getSpaceSettings(ctx.db));
    app.put("/admin/space-settings", { preHandler: requireRole("ADMIN") }, async (req) =>
      updateSpaceSettings(ctx.db, parseInput(SpaceSettingsSchema, req.body)),
    );

    // ── リアルタイム（WebSocket）: ルーム・自習室の合図、ホワイトボード、ルームのチャット ──
    app.get("/ws", { websocket: true }, (socket, req) => connectSocket(ctx, socket, req));
  };

/** WebSocket の接続を中継（Hub）につなぐ。ログインしていない・ほかのサイトからの接続は断る */
function connectSocket(ctx: AppContext, socket: WebSocket, req: FastifyRequest) {
  const user = req.currentUser;
  if (!user || !isSameOrigin(req)) {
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
  // 前の ping に返事（pong）が無ければ、切れたとみなして閉じる
  let alive = true;
  socket.on("pong", () => (alive = true));
  const pinger = setInterval(() => {
    if (!alive) {
      socket.terminate();
      return;
    }
    alive = false;
    socket.ping();
  }, PING_INTERVAL_MS);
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
}
