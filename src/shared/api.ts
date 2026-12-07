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
  | "INVALID_BIRTH_DATE" // 生年月日の書き方が読めない
  | "INVALID_CREDENTIALS" // コードかパスワード（塾長）・生年月日（生徒・講師）が違う
  | "NO_BIRTH_DATE" // 生年月日が登録されていない（塾長が登録するまでログインできない）
  | "LOCKED" // ロック中
  | "UNAUTHORIZED"
  | "FORBIDDEN";

export interface ApiError {
  error: AuthErrorCode | string;
  message: string;
  /** LOCKED のとき、解除される日時（ISO文字列） */
  lockedUntil?: string;
}
