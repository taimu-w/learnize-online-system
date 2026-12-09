/** 役割。ログインコードの桁数で判別する（生徒2桁、講師3桁、管理アカウント4桁）。管理者は管理者権限のある講師（User.isAdmin）、塾長はそのトップ（AppSettings.headAdminId） */
export type Role = "STUDENT" | "TEACHER" | "ADMIN";

export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "生徒",
  TEACHER: "講師",
  ADMIN: "管理アカウント",
};

/** ログインコードから役割を判別する。数字以外や桁数が合わないときは null */
export function roleFromLoginCode(code: string): Role | null {
  if (!/^[0-9]+$/.test(code)) return null;
  switch (code.length) {
    case 2:
      return "STUDENT";
    case 3:
      return "TEACHER";
    case 4:
      return "ADMIN";
    default:
      return null;
  }
}
