/**
 * 管理画面「外部サービス」: 無料枠のある外部サービスの使った量の目安（管理者権限を持つ講師以上に見せる）
 */
import type { RelayPlace } from "./realtime-types.js";

/** Cloudflare TURN の無料枠（月 1,000GB。docs/rooms-setup.md） */
export const TURN_FREE_GB = 1000;

export const RELAY_PLACE_LABEL: Record<RelayPlace, string> = {
  lesson: "リフレクションのルーム",
  study: "自習室の会話",
  meeting: "自習室の会議室",
};

export interface ExternalServicesView {
  /** 対象の月（"2026-12"、日本時間） */
  month: string;
  /** 通話の中継（Cloudflare TURN）。P2P でつながらなかった通話だけが使う */
  turn: {
    configured: boolean;
    freeGB: number;
    /** 中継でつながっていた延べ時間（分、人ごと） */
    minutes: number;
    /** 中継でやりとりした延べ量（バイト） */
    bytes: number;
    places: { place: RelayPlace; label: string; minutes: number; bytes: number }[];
  };
  /** 特別授業のビデオ通話（Daily） */
  daily: {
    configured: boolean;
    freeMinutes: number;
    /** ルームの画面を開いていた延べ時間（分、人数×時間） */
    minutes: number;
    lessons: { id: string; title: string; startAt: string; cancelled: boolean; minutes: number }[];
  };
}
