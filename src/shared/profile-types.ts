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

/** マイページでの変更の入力。生徒・講師とも生年月日、生徒は生徒だけの項目も */
export interface MyProfileUpdate {
  birthDate: string;
  student?: StudentFields;
}

/**
 * マイページに出す自分の情報。
 * 自分で変えられるもの: 生年月日・メールアドレス（確認コード）、生徒は学校・学年・文理・志望校・部活・目標。
 * コード・名前・ふりがなは塾長が変える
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
