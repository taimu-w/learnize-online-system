/**
 * 画面とサーバーで共通の型と関数: マイページ（生徒の項目、その上限と整え方）
 */
import type { Role } from "./roles.js";

/** 生徒だけの項目（生徒がマイページで自分で変えられる） */
export interface StudentFields {
  school: string;
  grade: string;
  track: string;
  /** 第1志望校 */
  firstChoiceSchool: string;
  /** 第2志望校 */
  secondChoiceSchool: string;
  club: string;
  goal: string;
}

/** 各項目の長さの上限 */
export const STUDENT_FIELD_MAX: Record<keyof StudentFields, number> = {
  school: 100,
  grade: 20,
  track: 20,
  firstChoiceSchool: 100,
  secondChoiceSchool: 100,
  club: 100,
  goal: 1000,
};

/** 項目の表示名（入力の誤りの案内に使う） */
export const STUDENT_FIELD_LABEL: Record<keyof StudentFields, string> = {
  school: "学校",
  grade: "学年",
  track: "文理選択",
  firstChoiceSchool: "第1志望校",
  secondChoiceSchool: "第2志望校",
  club: "部活",
  goal: "目標",
};

export const STUDENT_FIELD_KEYS = Object.keys(STUDENT_FIELD_MAX) as (keyof StudentFields)[];

/**
 * 生徒の項目の入力をそろえる（前後の空白を取り、全角英数を半角に）。
 * 目標は文章なので、全角・半角はそろえない
 */
export function normalizeStudentField(key: keyof StudentFields, value: string): string {
  return key === "goal" ? value.trim() : value.normalize("NFKC").trim();
}

/** マイページでの変更の入力。生徒・講師とも生年月日、生徒は生徒だけの項目も */
export interface MyProfileUpdate {
  birthDate: string;
  student?: StudentFields;
}

/**
 * マイページに出す自分の情報。
 * 自分で変えられるもの: 生年月日・メールアドレス（確認コード）、生徒は学校・学年・文理・志望校・部活・目標。
 * コード・名前・ふりがなは管理者が変える
 */
export interface MyProfile {
  role: Exclude<Role, "ADMIN">;
  loginCode: string;
  familyName: string;
  givenName: string;
  familyNameKana: string;
  givenNameKana: string;
  /** "YYYY-MM-DD" */
  birthDate: string | null;
  email: string;
  /** 生徒だけ */
  student: StudentFields | null;
  /** 確認コードを送って、確認を待っているメールアドレスの変更 */
  pendingEmail: { email: string; expiresAt: string; resendAvailableAt: string } | null;
}
