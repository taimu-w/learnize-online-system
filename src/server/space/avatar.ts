/**
 * 自習室のアバターの見た目の保存と読み込み
 */
import { z } from "zod";
import type { Db } from "../db.js";
import type { User } from "../../generated/prisma/client.js";
import type { AvatarDto } from "../../shared/room-types.js";
import { ACCESSORY_IDS, BOTTOM_IDS, HAIR_STYLE_IDS, normalizeLook, OUTFIT_IDS, SKIN_TONES } from "../../shared/avatar-look.js";
import { personName } from "../../shared/names.js";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "色の形が正しくありません");

export const AvatarInput = z.object({
  color: hex,
  skin: z.number().int().min(0).max(SKIN_TONES.length - 1),
  hair: z.enum(HAIR_STYLE_IDS),
  hairColor: hex,
  outfit: z.enum(OUTFIT_IDS),
  bottom: z.enum(BOTTOM_IDS),
  accessory: z.enum(ACCESSORY_IDS),
  nickname: z.string().trim().max(20, "表示名は20文字までです"),
});

/** 保存した見た目。保存していない人・項目は、人ごとに決まった「おまかせ」 */
export async function avatarOf(db: Db, user: Pick<User, "id" | "role" | "familyName" | "givenName">): Promise<AvatarDto> {
  const a = await db.avatar.findUnique({ where: { userId: user.id } });
  return {
    ...normalizeLook(a ?? {}, user.id),
    nickname: a?.nickname ?? "",
    defaultName: personName(user),
  };
}

export async function saveAvatar(db: Db, userId: string, input: z.infer<typeof AvatarInput>) {
  await db.avatar.upsert({ where: { userId }, update: input, create: { userId, ...input } });
}
