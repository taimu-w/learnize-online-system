import type { Role } from "./roles.js";

/** ログイン中の利用者（画面に返す情報） */
export interface MeResponse {
  id: string;
  role: Role;
  loginCode: string;
  familyName: string;
  givenName: string;
}

/** 認証APIのエラーコード */
export type AuthErrorCode =
  | "INVALID_INPUT" // 入力の形がおかしい
  | "INVALID_CREDENTIALS" // コードかパスワード（またはふりがな）が違う
  | "LOCKED" // ロック中
  | "NEEDS_REGISTRATION" // 初回登録がまだ
  | "ALREADY_REGISTERED" // 初回登録は済んでいる
  | "UNAUTHORIZED"
  | "FORBIDDEN";

export interface ApiError {
  error: AuthErrorCode | string;
  message: string;
  /** LOCKED のとき、解除される日時（ISO文字列） */
  lockedUntil?: string;
}
