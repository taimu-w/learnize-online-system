/**
 * 添付（画像・PDF）: 上限の確認、種類の判定、アップロードの記録、質問・チャットへのひも付け、保存期間を過ぎたものの削除。
 * 上限の考え方は docs/r2-setup.md
 */
import { canAdmin, type Role } from "../../shared/roles.js";
import { randomUUID } from "node:crypto";
import type { Db } from "../db.js";
import type { FileStore } from "./store.js";
import { getSettings } from "../admin/settings.js";
import { DAY_MS, jstMonthKey, jstMonthStart } from "../../shared/time.js";
import type { AttachmentConfig, AttachmentDto, AttachmentUsage } from "../../shared/attachment-types.js";
import { AppError } from "../errors.js";

/**
 * 添付（質問・回答・チャットで共用）の上限。Cloudflare R2 の無料枠（保存 10GB・書き込みなど 100万回／月・読み込み 1,000万回／月）に収める。
 * - 1ファイルの大きさ、保存しておける合計、保存日数は管理画面で変える（合計は 9,000MB まで）
 * - 1か月に保存できるファイルの数は固定（小さいファイルを大量に送られても書き込み回数が無料枠を超えないように）
 */
export const MAX_FILES_PER_POST = 5;
export const MONTHLY_FILE_LIMIT = 10_000;
/** 送らずに残ったファイル（質問・回答に付けていない）を消すまでの時間 */
export const ORPHAN_TTL_MS = DAY_MS;
/** ダウンロードのURLの有効時間（秒） */
export const SIGNED_URL_SECONDS = 300;

const MB = 1024 * 1024;

/** 添付を置けない・付けられないとき（種類・大きさ・上限など。status の既定は 400） */
export class AttachmentError extends AppError {
  constructor(message: string, status = 400) {
    super(message, status, "ATTACHMENT");
  }
}

/** ファイルの中身の先頭から種類を判定する（拡張子や申告された種類は信じない） */
export function detectType(b: Uint8Array): string | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  return null;
}

/** ファイル名を整える（パスや制御文字を除き、長さを抑える） */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
  return cleaned || "file";
}

const monthStart = (now: Date) => jstMonthStart(jstMonthKey(now));

export async function attachmentConfig(db: Db, store: FileStore): Promise<AttachmentConfig> {
  const s = await getSettings(db);
  return { enabled: store.configured, maxFileMB: s.attachmentMaxFileMB, maxFiles: MAX_FILES_PER_POST, retentionDays: s.attachmentRetentionDays };
}

export async function attachmentUsage(db: Db, store: FileStore, now: Date): Promise<AttachmentUsage> {
  const s = await getSettings(db);
  const [stored, monthly] = await Promise.all([
    db.attachment.aggregate({ where: { deletedAt: null }, _sum: { size: true } }),
    db.attachment.count({ where: { createdAt: { gte: monthStart(now) } } }),
  ]);
  return {
    enabled: store.configured,
    storedBytes: stored._sum.size ?? 0,
    storageLimitMB: s.attachmentStorageLimitMB,
    monthlyFiles: monthly,
    monthlyFileLimit: MONTHLY_FILE_LIMIT,
  };
}

/**
 * ファイルを受け取って R2 に置く。上限を超えるときは置かない。
 * 上限の確認と記録の作成を、ほかの保存と同時に動かないようにまとめて行う（同時に送られても合計を超えない）
 */
export async function saveUpload(
  db: Db,
  store: FileStore,
  input: { uploaderId: string; fileName: string; body: Uint8Array },
  now: Date,
) {
  if (!store.configured) throw new AttachmentError("添付の保存先が設定されていません", 503);
  const s = await getSettings(db);
  if (input.body.byteLength === 0) throw new AttachmentError("空のファイルは付けられません");
  if (input.body.byteLength > s.attachmentMaxFileMB * MB) {
    throw new AttachmentError(`1つのファイルは${s.attachmentMaxFileMB}MBまでです`, 413);
  }
  const contentType = detectType(input.body);
  if (!contentType) throw new AttachmentError("付けられるのは画像（JPEG・PNG・GIF・WebP）と PDF だけです");

  const storageKey = `attachments/${jstMonthKey(now)}/${randomUUID()}`;
  const row = await db.$transaction(async (tx) => {
    // 添付の保存は1つずつ（合計の確認と記録の作成の間に、ほかの保存が割り込まないように）
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(727001)");
    const [stored, monthly] = await Promise.all([
      tx.attachment.aggregate({ where: { deletedAt: null }, _sum: { size: true } }),
      tx.attachment.count({ where: { createdAt: { gte: monthStart(now) } } }),
    ]);
    if ((stored._sum.size ?? 0) + input.body.byteLength > s.attachmentStorageLimitMB * MB) {
      throw new AttachmentError("添付を置ける量の上限に達しています。古い添付が消えるまで（最大" + s.attachmentRetentionDays + "日）お待ちください。管理者に連絡してください", 507);
    }
    if (monthly >= MONTHLY_FILE_LIMIT) {
      throw new AttachmentError("今月の添付の数が上限に達しました。来月から付けられます", 507);
    }
    return tx.attachment.create({
      data: { storageKey, fileName: cleanFileName(input.fileName), contentType, size: input.body.byteLength, uploaderId: input.uploaderId, createdAt: now },
    });
  });
  try {
    await store.put(storageKey, input.body, contentType);
  } catch (e) {
    await db.attachment.delete({ where: { id: row.id } }).catch(() => undefined);
    throw e;
  }
  return toDto(row);
}

export function toDto(a: { id: string; fileName: string; contentType: string; size: number; deletedAt: Date | null }): AttachmentDto {
  return { id: a.id, fileName: a.fileName, contentType: a.contentType, size: a.size, expired: !!a.deletedAt, url: `/api/attachments/${a.id}` };
}

/** 送る前に付けたファイルを確かめる（自分が置いた、まだどこにも付けていない、消えていない） */
export async function checkOwnUnlinked(db: Db, uploaderId: string, ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  if (unique.length > MAX_FILES_PER_POST) throw new AttachmentError(`添付は1回に${MAX_FILES_PER_POST}つまでです`);
  const rows = await db.attachment.findMany({ where: { id: { in: unique } } });
  const ok = rows.filter((a) => a.uploaderId === uploaderId && !a.questionId && !a.answerId && !a.chatMessageId && !a.deletedAt);
  if (ok.length !== unique.length) throw new AttachmentError("添付のファイルが見つかりません。付け直してください");
  return unique;
}

/**
 * 見てよいか: 管理者、置いた本人、質問の生徒、いま割り当てられている講師、承認された回答なら質問の生徒、
 * チャットの発言ならその部屋の参加者（削除された発言の添付は管理者と本人だけ）
 */
export async function findViewable(db: Db, viewer: { id: string; role: Role; isAdmin?: boolean }, id: string) {
  const a = await db.attachment.findUnique({
    where: { id },
    include: {
      question: true,
      answer: { include: { question: true } },
      chatMessage: { include: { room: { include: { members: { where: { userId: viewer.id } } } } } },
    },
  });
  if (!a) return null;
  if (canAdmin(viewer) || a.uploaderId === viewer.id) return a;
  if (a.question) {
    if (a.question.studentId === viewer.id || a.question.teacherId === viewer.id) return a;
  }
  if (a.answer) {
    if (a.answer.teacherId === viewer.id) return a;
    if (a.answer.review === "APPROVED" && a.answer.question.studentId === viewer.id) return a;
  }
  if (a.chatMessage && !a.chatMessage.deletedAt && a.chatMessage.room.members.length > 0) return a;
  return null;
}

/**
 * 保存期間を過ぎた添付と、1日たっても送られなかった添付を R2 から消す（定時の処理で1分ごと）。
 * 行は残して deletedAt を入れる（画面には「保存期間が過ぎたため削除しました」と出す）
 */
export async function purgeAttachments(db: Db, store: FileStore, now: Date, limit = 200): Promise<number> {
  if (!store.configured) return 0;
  const { attachmentRetentionDays } = await getSettings(db);
  const expiredBefore = new Date(now.getTime() - attachmentRetentionDays * DAY_MS);
  const orphanBefore = new Date(now.getTime() - ORPHAN_TTL_MS);
  const rows = await db.attachment.findMany({
    where: {
      deletedAt: null,
      OR: [{ createdAt: { lt: expiredBefore } }, { createdAt: { lt: orphanBefore }, questionId: null, answerId: null, chatMessageId: null }],
    },
    take: limit,
    orderBy: { createdAt: "asc" },
  });
  let n = 0;
  for (const a of rows) {
    await store.delete(a.storageKey);
    await db.attachment.update({ where: { id: a.id }, data: { deletedAt: now } });
    n++;
  }
  return n;
}
