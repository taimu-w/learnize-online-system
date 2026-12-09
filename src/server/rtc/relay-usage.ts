/**
 * 通話の中継（Cloudflare TURN）を使った量の目安。
 * 映像・音声はサーバーを通らないので、画面（ブラウザ）が WebRTC の統計から
 * 「中継でつながっていた時間・やりとりした量」を測り、WebSocket で送ってくる（{ t: "relay" }）。
 * 日（日本時間）と場所ごとに足していく。人ごとの延べなので、2人とも中継なら2人分になる
 */
import type { Db } from "../db.js";
import type { RelayPlace } from "../../shared/realtime-types.js";
import { toJst } from "../../shared/time.js";

/** 1回の報告で受け付ける上限（画面は30秒ごとに送る。おかしな値で目安が崩れないように） */
const MAX_SECONDS_PER_REPORT = 120;
const MAX_BYTES_PER_REPORT = 500 * 1024 * 1024;

export async function recordRelayUsage(db: Db, place: RelayPlace, seconds: number, bytes: number, now: Date) {
  const s = Math.round(Math.min(MAX_SECONDS_PER_REPORT, Math.max(0, seconds)));
  const b = Math.round(Math.min(MAX_BYTES_PER_REPORT, Math.max(0, bytes)));
  if (s === 0 && b === 0) return;
  const dateKey = toJst(now).dateKey;
  await db.relayUsage.upsert({
    where: { dateKey_place: { dateKey, place } },
    update: { seconds: { increment: s }, bytes: { increment: BigInt(b) } },
    create: { dateKey, place, seconds: s, bytes: BigInt(b) },
  });
}

/** 月（"2026-12"）の、場所ごとの延べ（秒・バイト） */
export async function relayUsageOfMonth(db: Db, month: string) {
  const rows = await db.relayUsage.findMany({ where: { dateKey: { startsWith: `${month}-` } } });
  const byPlace: Record<RelayPlace, { seconds: number; bytes: number }> = {
    lesson: { seconds: 0, bytes: 0 },
    study: { seconds: 0, bytes: 0 },
    meeting: { seconds: 0, bytes: 0 },
  };
  for (const r of rows) {
    const p = byPlace[r.place as RelayPlace];
    if (!p) continue;
    p.seconds += r.seconds;
    p.bytes += Number(r.bytes);
  }
  return byPlace;
}
