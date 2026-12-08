import type { Db } from "../db.js";
import { getSettings } from "../admin/settings.js";
import { enqueue, type OutboxItem } from "../notify/outbox.js";
import { fullName } from "../../shared/names.js";
import { fmtDateTime } from "../notify/messages.js";
import { ROLE_LABEL, type Role } from "../../shared/roles.js";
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
 * - 削除された発言と自分の発言は数えない。塾長が参加していない部屋は対象外（読むだけのため）
 */
export async function enqueueChatUnread(db: Db, now: Date, appUrl?: string): Promise<number> {
  const s = await getSettings(db);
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
    const to = isAdmin ? s.adminEmail : (user.email ?? "");
    const name = (u: { role: Role; familyName: string; givenName: string }) => fullName(u) || ROLE_LABEL[u.role];
    const title =
      room.kind === "GROUP"
        ? `グループ「${room.name}」`
        : `${room.members.filter((m) => m.userId !== user.id).map((m) => name(m.user)).join("、") || "（削除された利用者）"}さんとのチャット`;
    const text = (channelHours: number) =>
      [
        ...(isAdmin ? [] : [`${name(user)}さん`, ""]),
        `${title}に、読んでいないメッセージが${Number(r.count)}件あります（${fmtDateTime(r.oldest)}から${channelHours}時間以上、既読が付いていません）。`,
        "アプリのチャットを開いて確認してください。",
        "",
        ...(appUrl ? [`アプリ: ${appUrl}`] : []),
        "※このメールはアプリから自動で送っています。",
      ].join("\n");
    const base = { userId: isAdmin ? null : user.id, to, toAdmin: isAdmin, subject: "【チャット】読んでいないメッセージがあります" };
    const streak = `${r.roomId}:${r.userId}:${r.lastReadAt.getTime()}`;
    items.push({ ...base, kind: "CHAT_UNREAD_EMAIL", dedupeKey: `chat-unread-email:${streak}`, text: text(s.chatUnreadEmailHours) });
    if (r.oldest.getTime() <= now.getTime() - s.chatUnreadLineHours * HOUR_MS) {
      items.push({ ...base, kind: "CHAT_UNREAD_LINE", preferLine: true, dedupeKey: `chat-unread-line:${streak}`, text: text(s.chatUnreadLineHours) });
    }
  }
  return enqueue(db, items, now);
}
