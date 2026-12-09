/**
 * チャット（リリース5）: 部屋（1対1・グループ）、発言、既読、未読の数。仕様は docs/spec/11-chat.md
 */
import type { Db } from "../db.js";
import { checkOwnUnlinked, toDto } from "../attachments/service.js";
import { personName } from "../../shared/names.js";
import { canAdmin, type Role } from "../../shared/roles.js";
import {
  CHAT_GROUP_NAME_MAX_LENGTH,
  CHAT_MESSAGE_MAX_LENGTH,
  CHAT_PAGE_SIZE,
  type ChatGroupInput,
  type ChatMessageView,
  type ChatPerson,
  type ChatRoomSummary,
  type ChatRoomView,
} from "../../shared/chat-types.js";
import { AppError } from "../errors.js";

/** チャットの操作ができないとき（status は 400 / 403 / 404） */
export class ChatError extends AppError {
  constructor(status: 400 | 403 | 404, message: string) {
    super(message, status, "CHAT");
  }
}

interface Me {
  id: string;
  role: Role;
  isAdmin?: boolean;
}

type PersonRow = { id: string; role: Role; familyName: string; givenName: string };

const person = (u: PersonRow): ChatPerson => ({ id: u.id, name: personName(u), role: u.role });
const ROLE_ORDER: Record<Role, number> = { ADMIN: 0, TEACHER: 1, STUDENT: 2 };
const byRoleThenCode = <T extends { role: Role; loginCode: string }>(a: T, b: T) =>
  ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.loginCode.localeCompare(b.loginCode);

export const directKeyOf = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

function cleanBody(body: string, allowEmpty = false): string {
  const text = body.replace(/\r\n/g, "\n").trim();
  if (!text && !allowEmpty) throw new ChatError(400, "メッセージを入力してください");
  if (text.length > CHAT_MESSAGE_MAX_LENGTH) throw new ChatError(400, `メッセージは${CHAT_MESSAGE_MAX_LENGTH}文字までです`);
  return text;
}

const roomInclude = {
  members: { include: { user: { select: { id: true, role: true, familyName: true, givenName: true, loginCode: true } } } },
  messages: {
    orderBy: { createdAt: "desc" as const },
    take: 1,
    include: {
      sender: { select: { id: true, role: true, familyName: true, givenName: true } },
      _count: { select: { attachments: true } },
    },
  },
};

type RoomRow = NonNullable<Awaited<ReturnType<typeof loadRoom>>>;
const loadRoom = (db: Db, roomId: string) => db.chatRoom.findUnique({ where: { id: roomId }, include: roomInclude });

/** 自分の未読の数（部屋ごと） */
async function unreadCounts(db: Db, userId: string): Promise<Map<string, number>> {
  const rows = await db.$queryRaw<{ roomId: string; count: bigint }[]>`
    SELECT m."roomId", COUNT(*)::bigint AS count
    FROM "ChatMessage" m
    JOIN "ChatMember" cm ON cm."roomId" = m."roomId" AND cm."userId" = ${userId}
    WHERE m."senderId" <> ${userId} AND m."deletedAt" IS NULL AND m."createdAt" > cm."lastReadAt"
    GROUP BY m."roomId"`;
  return new Map(rows.map((r) => [r.roomId, Number(r.count)]));
}

function summarize(room: RoomRow, me: Me, unread: number): ChatRoomSummary {
  const members = [...room.members.map((m) => m.user)].sort(byRoleThenCode);
  const isMember = members.some((m) => m.id === me.id);
  let title = room.name;
  if (room.kind === "DIRECT") {
    const others = members.filter((m) => m.id !== me.id);
    // 管理者が他の人どうしの部屋を見るときは2人の名前を並べる
    title = isMember
      ? others.map(personName).join("、") || "（削除された利用者）"
      : members.map(personName).join(" と ");
  }
  const last = room.messages[0];
  return {
    id: room.id,
    kind: room.kind,
    title,
    isMember,
    members: members.map(person),
    lastMessage: last
      ? {
          body: last.deletedAt ? "" : last.body || (last._count.attachments > 0 ? "（画像・PDF）" : ""),
          senderName: personName(last.sender),
          createdAt: last.createdAt.toISOString(),
          deleted: !!last.deletedAt,
        }
      : null,
    lastMessageAt: room.lastMessageAt?.toISOString() ?? null,
    unread: isMember ? unread : 0,
  };
}

/** 部屋の一覧。管理者が all を付けると、参加していない部屋も含める（管理者は内容を読める） */
export async function listRooms(db: Db, me: Me, opts: { all?: boolean } = {}): Promise<ChatRoomSummary[]> {
  const all = opts.all && canAdmin(me);
  const [rooms, unread] = await Promise.all([
    db.chatRoom.findMany({
      where: all ? {} : { members: { some: { userId: me.id } } },
      include: roomInclude,
      orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    }),
    unreadCounts(db, me.id),
  ]);
  return rooms.map((r) => summarize(r, me, unread.get(r.id) ?? 0));
}

/** 未読の合計（タブの印に使う） */
export async function unreadTotal(db: Db, userId: string): Promise<number> {
  let total = 0;
  for (const n of (await unreadCounts(db, userId)).values()) total += n;
  return total;
}

/** 部屋を読める人か確かめる。参加者か管理者 */
async function readableRoom(db: Db, me: Me, roomId: string): Promise<RoomRow> {
  const room = await loadRoom(db, roomId);
  if (!room) throw new ChatError(404, "チャットが見つかりません");
  const isMember = room.members.some((m) => m.userId === me.id);
  if (!isMember && !canAdmin(me)) throw new ChatError(404, "チャットが見つかりません");
  return room;
}

/**
 * 部屋の発言（新しい方から CHAT_PAGE_SIZE 件。before を付けるとその発言より前）。
 * 参加者が最新の発言を開いたら既読にする（参加していない管理者が読んでも既読にはしない）。
 * 削除された発言は、管理者にだけ削除前の文と添付を見せる
 */
export async function roomView(db: Db, me: Me, roomId: string, now: Date, before?: string): Promise<ChatRoomView> {
  const room = await readableRoom(db, me, roomId);
  const isMember = room.members.some((m) => m.userId === me.id);
  let cursorAt: Date | undefined;
  if (before) {
    const b = await db.chatMessage.findFirst({ where: { id: before, roomId } });
    if (!b) throw new ChatError(404, "メッセージが見つかりません");
    cursorAt = b.createdAt;
  }
  if (isMember && !before) {
    await db.chatMember.update({ where: { roomId_userId: { roomId, userId: me.id } }, data: { lastReadAt: now } });
  }
  const rows = await db.chatMessage.findMany({
    where: { roomId, ...(cursorAt ? { createdAt: { lt: cursorAt } } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: CHAT_PAGE_SIZE + 1,
    include: {
      sender: { select: { id: true, role: true, familyName: true, givenName: true } },
      attachments: { orderBy: { createdAt: "asc" } },
    },
  });
  const hasMore = rows.length > CHAT_PAGE_SIZE;
  const page = rows.slice(0, CHAT_PAGE_SIZE).reverse();
  // 既読の数は、最新の状態（自分が今読んだことも含む）で数える
  const members = await db.chatMember.findMany({ where: { roomId } });
  const showDeleted = canAdmin(me);
  const messages: ChatMessageView[] = page.map((m) => ({
    id: m.id,
    senderId: m.senderId,
    senderName: personName(m.sender),
    body: m.deletedAt && !showDeleted ? "" : m.body,
    attachments: m.deletedAt && !showDeleted ? [] : m.attachments.map(toDto),
    createdAt: m.createdAt.toISOString(),
    editedAt: m.editedAt?.toISOString() ?? null,
    deleted: !!m.deletedAt,
    mine: m.senderId === me.id,
    readCount: members.filter((x) => x.userId !== m.senderId && x.lastReadAt >= m.createdAt).length,
  }));
  // 開いたので未読はなくなる
  return { room: summarize(room, me, 0), messages, hasMore, canPost: isMember };
}

/** 発言する（参加者だけ）。画像・PDFは先に /api/attachments に置き、その id を付ける（文字は無くてもよい） */
export async function postMessage(db: Db, me: Me, roomId: string, body: string, now: Date, attachmentIds: string[] = []) {
  const text = cleanBody(body, attachmentIds.length > 0);
  const room = await readableRoom(db, me, roomId);
  if (!room.members.some((m) => m.userId === me.id)) throw new ChatError(403, "参加していないチャットには書き込めません");
  const ids = await checkOwnUnlinked(db, me.id, attachmentIds);
  return db.$transaction(async (tx) => {
    const message = await tx.chatMessage.create({ data: { roomId, senderId: me.id, body: text, createdAt: now } });
    if (ids.length) await tx.attachment.updateMany({ where: { id: { in: ids } }, data: { chatMessageId: message.id } });
    await tx.chatRoom.update({ where: { id: roomId }, data: { lastMessageAt: now } });
    await tx.chatMember.update({ where: { roomId_userId: { roomId, userId: me.id } }, data: { lastReadAt: now } });
    return message;
  });
}

async function ownMessage(db: Db, me: Me, messageId: string) {
  const m = await db.chatMessage.findUnique({
    where: { id: messageId },
    include: { room: { include: { members: true } }, _count: { select: { attachments: true } } },
  });
  if (!m || !m.room.members.some((x) => x.userId === me.id)) throw new ChatError(404, "メッセージが見つかりません");
  if (m.senderId !== me.id) throw new ChatError(403, "自分のメッセージだけ編集・削除できます");
  if (m.deletedAt) throw new ChatError(400, "削除したメッセージは編集できません");
  return m;
}

/** 自分の発言を直す（添付のある発言は、文字を空にしてもよい） */
export async function editMessage(db: Db, me: Me, messageId: string, body: string, now: Date) {
  const m = await ownMessage(db, me, messageId);
  const text = cleanBody(body, m._count.attachments > 0);
  await db.chatMessage.update({ where: { id: messageId }, data: { body: text, editedAt: now } });
}

/** 自分の発言を消す。生徒・講師には「削除されました」と出す。本文と添付は残し、管理者は読める */
export async function deleteMessage(db: Db, me: Me, messageId: string, now: Date) {
  await ownMessage(db, me, messageId);
  await db.chatMessage.update({ where: { id: messageId }, data: { deletedAt: now } });
}

/** 1対1を始める（すでにあればその部屋）。どの組み合わせでもよい */
export async function openDirect(db: Db, me: Me, otherId: string, now: Date): Promise<string> {
  if (otherId === me.id) throw new ChatError(400, "自分とのチャットは作れません");
  const other = await db.user.findUnique({ where: { id: otherId } });
  if (!other) throw new ChatError(404, "相手が見つかりません");
  const directKey = directKeyOf(me.id, otherId);
  const existing = await db.chatRoom.findUnique({ where: { directKey } });
  if (existing) return existing.id;
  try {
    const room = await db.chatRoom.create({
      data: {
        kind: "DIRECT",
        directKey,
        createdById: me.id,
        createdAt: now,
        members: { create: [{ userId: me.id, joinedAt: now, lastReadAt: now }, { userId: otherId, joinedAt: now, lastReadAt: now }] },
      },
    });
    return room.id;
  } catch {
    // 同時に作られたとき
    const again = await db.chatRoom.findUnique({ where: { directKey } });
    if (again) return again.id;
    throw new ChatError(400, "チャットを作れませんでした");
  }
}

/** 1対1の相手の候補（自分以外の全員） */
export async function contacts(db: Db, me: Me): Promise<ChatPerson[]> {
  const users = await db.user.findMany({
    where: { id: { not: me.id } },
    select: { id: true, role: true, familyName: true, givenName: true, loginCode: true },
  });
  return users.sort(byRoleThenCode).map(person);
}

async function validGroup(db: Db, input: ChatGroupInput) {
  const name = input.name.trim();
  if (!name) throw new ChatError(400, "グループの名前を入力してください");
  if (name.length > CHAT_GROUP_NAME_MAX_LENGTH) throw new ChatError(400, `グループの名前は${CHAT_GROUP_NAME_MAX_LENGTH}文字までです`);
  const ids = [...new Set(input.memberIds)];
  if (ids.length < 2) throw new ChatError(400, "メンバーを2人以上選んでください");
  const found = await db.user.count({ where: { id: { in: ids } } });
  if (found !== ids.length) throw new ChatError(400, "見つからないメンバーが含まれています");
  return { name, ids };
}

/** 管理者: グループを作る */
export async function createGroup(db: Db, me: Me, input: ChatGroupInput, now: Date): Promise<string> {
  const { name, ids } = await validGroup(db, input);
  const room = await db.chatRoom.create({
    data: {
      kind: "GROUP",
      name,
      createdById: me.id,
      createdAt: now,
      members: { create: ids.map((userId) => ({ userId, joinedAt: now, lastReadAt: now })) },
    },
  });
  return room.id;
}

async function groupRoom(db: Db, roomId: string) {
  const room = await db.chatRoom.findUnique({ where: { id: roomId }, include: { members: true } });
  if (!room || room.kind !== "GROUP") throw new ChatError(404, "グループが見つかりません");
  return room;
}

/** 管理者: グループの名前とメンバーを変える。新しく入った人は、入る前の発言を未読にしない */
export async function updateGroup(db: Db, roomId: string, input: ChatGroupInput, now: Date) {
  const room = await groupRoom(db, roomId);
  const { name, ids } = await validGroup(db, input);
  const current = new Set(room.members.map((m) => m.userId));
  const added = ids.filter((id) => !current.has(id));
  const removed = [...current].filter((id) => !ids.includes(id));
  await db.$transaction([
    db.chatRoom.update({ where: { id: roomId }, data: { name } }),
    db.chatMember.deleteMany({ where: { roomId, userId: { in: removed } } }),
    db.chatMember.createMany({ data: added.map((userId) => ({ roomId, userId, joinedAt: now, lastReadAt: now })) }),
  ]);
}

/** 管理者: グループを消す（発言もすべて消える） */
export async function deleteGroup(db: Db, roomId: string) {
  await groupRoom(db, roomId);
  await db.chatRoom.delete({ where: { id: roomId } });
}
