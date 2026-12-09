/**
 * チャットで既読が付かないまま時間がたった人へのお知らせ（メール → LINE）
 */
import type { Db } from "../db.js";
import { getHeadAdmin, getSettings } from "../admin/settings.js";
import { enqueue, type OutboxItem } from "../notify/outbox.js";
import { personName } from "../../shared/names.js";
import { chatUnread } from "../notify/messages.js";
import { HOUR_MS } from "../../shared/time.js";

interface UnreadRow {
  roomId: string;
  userId: string;
  lastReadAt: Date;
  oldest: Date;
  count: bigint;
}

/**
 * チャットで既読が付かないまま時間がたった人に知らせる（定時の処理で1分ごとに呼ぶ）。
 * - 設定の時間（初期値24時間）たったらメール、さらに設定の時間（初期値48時間）たったら LINE（LINE 未連携ならメール）
 * - 部屋ごとに「最後に読んだ時から」1回ずつ。チャットを開くと数え直す（dedupeKey に最後に読んだ時刻を入れる）
 * - 削除された発言と自分の発言は数えない。管理者が参加していない部屋は対象外（読むだけのため）
 */
export async function enqueueChatUnread(db: Db, now: Date, appUrl?: string): Promise<number> {
  const s = await getSettings(db);
  // 4桁のシステム管理者あての分は、塾長（管理者のトップの講師）のメールに送る
  const headEmail = (await getHeadAdmin(db))?.email ?? "";
  const emailBefore = new Date(now.getTime() - s.chatUnreadEmailHours * HOUR_MS);
  const rows = await db.$queryRaw<UnreadRow[]>`
    SELECT cm."roomId", cm."userId", cm."lastReadAt", MIN(m."createdAt") AS oldest, COUNT(*)::bigint AS count
    FROM "ChatMember" cm
    JOIN "ChatMessage" m ON m."roomId" = cm."roomId"
    WHERE m."senderId" <> cm."userId" AND m."deletedAt" IS NULL AND m."createdAt" > cm."lastReadAt"
    GROUP BY cm."roomId", cm."userId", cm."lastReadAt"
    HAVING MIN(m."createdAt") <= ${emailBefore}`;
  if (rows.length === 0) return 0;

  const [users, rooms] = await Promise.all([
    db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } } }),
    db.chatRoom.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.roomId))] } },
      include: { members: { include: { user: true } } },
    }),
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  const items: OutboxItem[] = [];
  for (const r of rows) {
    const user = userById.get(r.userId);
    const room = roomById.get(r.roomId);
    if (!user || !room) continue;
    const isAdmin = user.role === "ADMIN";
    const to = isAdmin ? headEmail : (user.email ?? "");
    const title =
      room.kind === "GROUP"
        ? `グループ「${room.name}」`
        : `${room.members.filter((m) => m.userId !== user.id).map((m) => personName(m.user)).join("、") || "（削除された利用者）"}さんとのチャット`;
    const text = (hours: number) => chatUnread(isAdmin ? null : personName(user), title, Number(r.count), r.oldest, hours, appUrl);
    const base = { userId: isAdmin ? null : user.id, to, toAdmin: isAdmin };
    const streak = `${r.roomId}:${r.userId}:${r.lastReadAt.getTime()}`;
    items.push({ ...base, kind: "CHAT_UNREAD_EMAIL", dedupeKey: `chat-unread-email:${streak}`, ...text(s.chatUnreadEmailHours) });
    if (r.oldest.getTime() <= now.getTime() - s.chatUnreadLineHours * HOUR_MS) {
      items.push({ ...base, kind: "CHAT_UNREAD_LINE", preferLine: true, dedupeKey: `chat-unread-line:${streak}`, ...text(s.chatUnreadLineHours) });
    }
  }
  return enqueue(db, items, now);
}
