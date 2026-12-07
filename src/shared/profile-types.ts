import type { Role } from "./roles.js";

/** マイページに出す自分の情報（変えられるのはメールアドレスだけ。ほかは塾長が変える） */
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
  student: { school: string; grade: string; track: string } | null;
  /** 確認コードを送って、確認を待っているメールアドレスの変更 */
  pendingEmail: { email: string; expiresAt: string; resendAvailableAt: string } | null;
}
