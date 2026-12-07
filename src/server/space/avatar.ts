import { z } from "zod";
import type { Db } from "../db.js";
import type { User } from "../../generated/prisma/client.js";
import { AVATAR_COLORS, type AvatarDto } from "../../shared/room-types.js";
import { personName } from "../rooms/service.js";

export const AvatarInput = z.object({
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "色の形が正しくありません"),
  emoji: z.string().max(16, "絵文字は1つにしてください"),
  nickname: z.string().trim().max(20, "表示名は20文字までです"),
});

export async function avatarOf(db: Db, user: Pick<User, "id" | "role" | "familyName" | "givenName">): Promise<AvatarDto> {
  const a = await db.avatar.findUnique({ where: { userId: user.id } });
  return {
    color: a?.color ?? AVATAR_COLORS[0],
    emoji: a?.emoji ?? "",
    nickname: a?.nickname ?? "",
    defaultName: personName(user),
  };
}

export async function saveAvatar(db: Db, userId: string, input: z.infer<typeof AvatarInput>) {
  await db.avatar.upsert({ where: { userId }, update: input, create: { userId, ...input } });
}
