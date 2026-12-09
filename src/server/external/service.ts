/**
 * 管理画面「外部サービス」: 無料枠のある外部サービス（通話の中継 Cloudflare TURN・特別授業の Daily）を、月ごとにどれだけ使ったかの目安
 */
import type { Db } from "../db.js";
import type { IceProvider } from "../rtc/ice.js";
import type { DailyProvider } from "../rtc/daily.js";
import { relayUsageOfMonth } from "../rtc/relay-usage.js";
import { dailyUsageOfMonth } from "../special/service.js";
import { RELAY_PLACE_LABEL, TURN_FREE_GB, type ExternalServicesView } from "../../shared/external-types.js";
import type { RelayPlace } from "../../shared/realtime-types.js";

const minutes = (sec: number) => Math.round(sec / 60);

export async function externalServicesView(db: Db, deps: { ice: IceProvider; daily: DailyProvider }, month: string, now: Date): Promise<ExternalServicesView> {
  const [relay, daily] = await Promise.all([relayUsageOfMonth(db, month), dailyUsageOfMonth(db, month, now)]);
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
    daily: { configured: deps.daily.configured, ...daily },
  };
}
