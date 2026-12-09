/**
 * 画面とサーバーで共通の型: ログインした自分の情報と、認証のエラーコード
 */
import type { Role } from "./roles.js";

/** ログイン中の利用者（画面に返す情報） */
export interface MeResponse {
  id: string;
  role: Role;
  /** 管理画面を使えるか（管理者権限のある講師、またはシステム管理者） */
  isAdmin: boolean;
  /**
   * メールアドレスの登録がまだで、最初にメール認証の画面を出すか（生徒・講師）。
   * メールを送れない（Gmail 未設定）ときは確かめられないので false
   */
  needsEmail: boolean;
  loginCode: string;
  familyName: string;
  givenName: string;
}

/** 認証APIのエラーコード */
export type AuthErrorCode =
  | "INVALID_INPUT" // 入力の形がおかしい
  | "INVALID_BIRTH_DATE" // 生年月日の書き方が読めない
  | "INVALID_CREDENTIALS" // コードかパスワード（管理者）・生年月日（生徒・講師）・ふりがな（初回登録）が違う
  | "NEEDS_REGISTRATION" // 初回登録がまだ（生年月日が登録されていない）
  | "ALREADY_REGISTERED" // 初回登録は済んでいる
  | "LOCKED" // ロック中
  | "UNAUTHORIZED"
  | "FORBIDDEN";

export interface ApiError {
  error: AuthErrorCode | string;
  message: string;
  /** LOCKED のとき、解除される日時（ISO文字列） */
  lockedUntil?: string;
}
