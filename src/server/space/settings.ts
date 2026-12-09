/**
 * 自習室・ルームの設定（ルームに入れる時刻・閉じるまでの時間、自習室の開く時間、同時に話せる人数、会議室の時間と人数）の読み書き
 */
import { z } from "zod";
import type { Db } from "../db.js";
import type { SpaceSettingsDto } from "../../shared/room-types.js";
import { parseStudyHours, StudyHoursSchema } from "./hours.js";

export const SpaceSettingsSchema = z.object({
  roomOpenMinutesBefore: z.number().int().min(0, "入れるのは0分前以上にしてください").max(60, "入れるのは60分前までにしてください"),
  roomCloseMinutesAfterLeave: z.number().int().min(0, "閉じるまでの時間は0分以上にしてください").max(120, "閉じるまでの時間は120分までにしてください"),
  studyRoomHours: StudyHoursSchema,
  studyRoomMaxTalkers: z.number().int().min(2, "同時に話せる人数は2人以上にしてください").max(6, "同時に話せる人数は6人までにしてください（P2P のため）"),
  meetingRoomMinutes: z.number().int().min(5, "会議室の時間は5分以上にしてください").max(180, "会議室の時間は180分までにしてください"),
  meetingRoomMaxPeople: z.number().int().min(2, "会議室の人数は2人以上にしてください").max(6, "会議室の人数は6人までにしてください（P2P のため）"),
});

export async function getSpaceSettings(db: Db): Promise<SpaceSettingsDto> {
  const s = await db.spaceSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  return {
    roomOpenMinutesBefore: s.roomOpenMinutesBefore,
    roomCloseMinutesAfterLeave: s.roomCloseMinutesAfterLeave,
    studyRoomHours: parseStudyHours(s.studyRoomHours),
    studyRoomMaxTalkers: s.studyRoomMaxTalkers,
    meetingRoomMinutes: s.meetingRoomMinutes,
    meetingRoomMaxPeople: s.meetingRoomMaxPeople,
  };
}

export async function updateSpaceSettings(db: Db, input: SpaceSettingsDto): Promise<SpaceSettingsDto> {
  const data = { ...input, studyRoomHours: [...input.studyRoomHours].sort((a, b) => a.weekday - b.weekday).map((h) => ({ weekday: h.weekday, open: h.open, close: h.close })) };
  await db.spaceSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  return getSpaceSettings(db);
}
