/**
 * アプリの設定（AppSettings の1行）の読み書きと、その入力の確認。
 * 曜日・時間帯・締め切り・催促の時刻などは、すべてここから管理画面で変えられる（CLAUDE.md の方針3）
 */
import { z } from "zod";
import type { Db } from "../db.js";
import type { SettingsDto } from "../../shared/admin-types.js";
import { parseHHMM, slotTimesOfRange, slotTimesOfWeekday, timeRangesOfWeekday, WEEKDAY_LABELS, weekPoint, type WeekdayTimeRanges } from "../../shared/time.js";
import { hhmmSchema } from "../schemas.js";

const hhmm = hhmmSchema;
const offset = z.number().int().min(-7).max(0);
const timeRange = z.object({ start: hhmm, end: hhmm });
/** 曜日ごとの時間帯。キーは "0"〜"6"、1つの曜日に4つまで。空の配列は「いつもと同じ」 */
const weekdayTimeRanges = z.record(z.string().regex(/^[0-6]$/, "曜日の番号が正しくありません"), z.array(timeRange).max(4, "1つの曜日の時間帯は4つまでです"));

export const SettingsSchema = z
  .object({
    lessonWeekdays: z.array(z.number().int().min(0).max(6)).min(1, "授業の曜日を1つ以上選んでください"),
    dayStartTime: hhmm,
    dayEndTime: hhmm,
    slotMinutes: z.number().int().min(10).max(180),
    weekdayTimeRanges: weekdayTimeRanges.default({}),
    teacherDeadlineDayOffset: offset,
    teacherDeadlineTime: hhmm,
    studentOpenDayOffset: offset,
    studentOpenTime: hhmm,
    studentDeadlineDayOffset: offset,
    studentDeadlineTime: hhmm,
    teacherReminderDayOffset: offset,
    teacherReminderTime: hhmm,
    studentReminderDayOffset: offset,
    studentReminderTime: hhmm,
    noSubmissionNoticeDayOffset: offset,
    noSubmissionNoticeTime: hhmm,
    maxParallelLessons: z.number().int().min(1).max(10),
    maxWeeklyPerSubject: z.number().int().min(1).max(7),
    morningReminderTime: hhmm,
    lessonReminderMinutesBefore: z.number().int().min(5).max(180),
    lineFriendUrl: z.union([z.literal(""), z.string().trim().url("友だち追加のURLの形が正しくありません").refine((u) => u.startsWith("https://"), "友だち追加のURLは https:// で始まるものを入力してください")]).default(""),
    questionDueDays: z.number().int().min(1).max(30),
    attachmentMaxFileMB: z.number().int().min(1, "1ファイルの上限は1MB以上にしてください").max(20, "1ファイルの上限は20MBまでです"),
    // R2 の無料枠は 10GB。余裕を残して 9,000MB まで
    attachmentStorageLimitMB: z.number().int().min(100, "添付の合計の上限は100MB以上にしてください").max(9000, "添付の合計の上限は9,000MBまでです（R2 の無料枠 10GB に収めるため）"),
    attachmentRetentionDays: z.number().int().min(1, "添付の保存日数は1日以上にしてください").max(14, "添付の保存日数は14日までです"),
    chatUnreadEmailHours: z.number().int().min(1, "チャットのメールは1時間以上にしてください").max(168, "チャットのメールは168時間（7日）までです"),
    chatUnreadLineHours: z.number().int().min(1, "チャットの LINE は1時間以上にしてください").max(168, "チャットの LINE は168時間（7日）までです"),
    headAdminId: z.string().nullable(),
  })
  .superRefine((s, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    // 時間帯の確認（曜日ごと）
    for (const wd of s.lessonWeekdays) {
      const label = s.weekdayTimeRanges[String(wd)]?.length ? `${WEEKDAY_LABELS[wd]}曜の時間帯` : "いつもの時間帯";
      const ranges = timeRangesOfWeekday(s, wd);
      for (const r of ranges) {
        if (parseHHMM(r.start)! >= parseHHMM(r.end)!) issue(`${label}（${r.start}〜${r.end}）は、終わりを始まりより後にしてください`);
        else if (slotTimesOfRange(r, s.slotMinutes).length === 0) issue(`${label}（${r.start}〜${r.end}）に、${s.slotMinutes}分の枠が1つも入りません`);
      }
      for (let i = 1; i < ranges.length; i++) {
        if (parseHHMM(ranges[i]!.start)! < parseHHMM(ranges[i - 1]!.end)!) {
          issue(`${label}の ${ranges[i - 1]!.start}〜${ranges[i - 1]!.end} と ${ranges[i]!.start}〜${ranges[i]!.end} が重なっています`);
        }
      }
    }
    // 順番の確認（日付は任意の週で比べてよい）
    const w = "2026-12-07";
    const at = (o: number, t: string) => weekPoint(w, o, t).getTime();
    if (at(s.studentOpenDayOffset, s.studentOpenTime) >= at(s.studentDeadlineDayOffset, s.studentDeadlineTime)) {
      issue("生徒の提出開始は、生徒の締め切りより前にしてください");
    }
    if (at(s.teacherReminderDayOffset, s.teacherReminderTime) >= at(s.teacherDeadlineDayOffset, s.teacherDeadlineTime)) {
      issue("講師の催促は、講師の締め切りより前にしてください");
    }
    const sr = at(s.studentReminderDayOffset, s.studentReminderTime);
    if (sr >= at(s.studentDeadlineDayOffset, s.studentDeadlineTime) || sr < at(s.studentOpenDayOffset, s.studentOpenTime)) {
      issue("生徒の催促は、生徒の提出期間の中にしてください");
    }
    // 朝のリマインドは、どの曜日でも最初の授業より前（土曜だけ午前もある、などのとき）
    const firstStarts = s.lessonWeekdays.map((wd) => slotTimesOfWeekday(s, wd)[0]).filter((t): t is string => !!t).sort();
    if (firstStarts[0] && parseHHMM(s.morningReminderTime)! >= parseHHMM(firstStarts[0])!) {
      issue(`当日の朝のリマインドは、最初の授業の開始（いちばん早い曜日で ${firstStarts[0]}）より前にしてください`);
    }
    if (s.chatUnreadLineHours <= s.chatUnreadEmailHours) {
      issue("チャットの LINE のお知らせは、メールのお知らせより後（長い時間）にしてください");
    }
    if (at(s.noSubmissionNoticeDayOffset, s.noSubmissionNoticeTime) <= at(s.studentDeadlineDayOffset, s.studentDeadlineTime)) {
      issue("未提出の生徒への連絡は、生徒の締め切りより後にしてください");
    }
  });

export async function getSettings(db: Db): Promise<SettingsDto> {
  const s = await db.appSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  const { id: _id, updatedAt: _u, ...dto } = s;
  return { ...dto, lessonWeekdays: [...dto.lessonWeekdays].sort(), weekdayTimeRanges: cleanRanges(dto.weekdayTimeRanges as WeekdayTimeRanges) };
}

/** 曜日ごとの時間帯を整える: 空の曜日は落とし、時間帯は開始の早い順にする */
function cleanRanges(v: WeekdayTimeRanges | null | undefined): WeekdayTimeRanges {
  const out: WeekdayTimeRanges = {};
  for (const [k, ranges] of Object.entries(v ?? {})) {
    if (!/^[0-6]$/.test(k) || !Array.isArray(ranges) || ranges.length === 0) continue;
    out[k] = [...ranges].sort((a, b) => a.start.localeCompare(b.start)).map((r) => ({ start: r.start, end: r.end }));
  }
  return out;
}

/** 塾長（管理者のトップ）の講師。いなければ null */
export async function getHeadAdmin(db: Db) {
  const s = await db.appSettings.findUnique({ where: { id: 1 }, include: { headAdmin: true } });
  return s?.headAdmin ?? null;
}

/** 塾長に選べるか（管理者権限を持つ講師だけ）。だめなら理由を返す */
export async function checkHeadAdmin(db: Db, id: string | null): Promise<string | null> {
  if (id === null) return null;
  const u = await db.user.findUnique({ where: { id } });
  if (!u || u.role !== "TEACHER" || !u.isAdmin) return "塾長には、管理者権限を持つ講師を選んでください";
  return null;
}

export async function updateSettings(db: Db, input: SettingsDto): Promise<SettingsDto> {
  const data = { ...input, lessonWeekdays: [...new Set(input.lessonWeekdays)].sort(), weekdayTimeRanges: cleanRanges(input.weekdayTimeRanges) as Record<string, { start: string; end: string }[]> };
  await db.appSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  return getSettings(db);
}
