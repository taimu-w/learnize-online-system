/**
 * 管理画面「外部サービス」: 無料枠のある外部サービス（通話の中継 Cloudflare TURN・特別授業の Daily）を、月ごとにどれだけ使ったかの目安
 */
import type { Db } from "../db.js";
import type { IceProvider } from "../rtc/ice.js";
import type { DailyProvider } from "../rtc/daily.js";
import type { FileStore } from "../attachments/store.js";
import { attachmentUsage } from "../attachments/service.js";
import { jstMonthStart, shiftMonth } from "../../shared/time.js";
import { relayUsageOfMonth } from "../rtc/relay-usage.js";
import { dailyUsageOfMonth } from "../special/service.js";
import { R2_FREE_GB, RELAY_PLACE_LABEL, TURN_FREE_GB, type ExternalServicesView } from "../../shared/external-types.js";
import type { RelayPlace } from "../../shared/realtime-types.js";

const minutes = (sec: number) => Math.round(sec / 60);

export async function externalServicesView(db: Db, deps: { ice: IceProvider; daily: DailyProvider; store: FileStore }, month: string, now: Date): Promise<ExternalServicesView> {
  const monthRange = { gte: jstMonthStart(month), lt: jstMonthStart(shiftMonth(month, 1)) };
  const [relay, daily, usage, stored, ofMonth] = await Promise.all([
    relayUsageOfMonth(db, month),
    dailyUsageOfMonth(db, month, now),
    attachmentUsage(db, deps.store, now),
    db.attachment.groupBy({ by: ["contentType"], where: { deletedAt: null }, _sum: { size: true }, _count: { _all: true } }),
    db.attachment.aggregate({ where: { createdAt: monthRange }, _sum: { size: true }, _count: { _all: true } }),
  ]);
  const kinds = (["image", "pdf"] as const).map((kind) => {
    const rows = stored.filter((r) => (kind === "pdf" ? r.contentType === "application/pdf" : r.contentType !== "application/pdf"));
    return {
      kind,
      label: kind === "pdf" ? "PDF" : "画像",
      files: rows.reduce((n, r) => n + r._count._all, 0),
      bytes: rows.reduce((n, r) => n + (r._sum.size ?? 0), 0),
    };
  });
  const places = (Object.keys(RELAY_PLACE_LABEL) as RelayPlace[]).map((place) => ({
    place,
    label: RELAY_PLACE_LABEL[place],
    minutes: minutes(relay[place].seconds),
    bytes: relay[place].bytes,
  }));
  return {
    month,
    turn: {
      configured: deps.ice.turnConfigured,
      freeGB: TURN_FREE_GB,
      minutes: minutes(Object.values(relay).reduce((s, p) => s + p.seconds, 0)),
      bytes: places.reduce((s, p) => s + p.bytes, 0),
      places,
    },
    attachments: { ...usage, freeGB: R2_FREE_GB, kinds, month: { files: ofMonth._count._all, bytes: ofMonth._sum.size ?? 0 } },
    daily: { configured: deps.daily.configured, ...daily },
  };
}
