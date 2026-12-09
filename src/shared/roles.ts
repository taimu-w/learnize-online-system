/** 役割。ログインコードの桁数で判別する（生徒3桁、講師2桁、塾長4桁） */
export type Role = "STUDENT" | "TEACHER" | "ADMIN";

export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "生徒",
  TEACHER: "講師",
  ADMIN: "塾長",
};

/** ログインコードから役割を判別する。数字以外や桁数が合わないときは null */
export function roleFromLoginCode(code: string): Role | null {
  if (!/^[0-9]+$/.test(code)) return null;
  switch (code.length) {
    case 3:
      return "STUDENT";
    case 2:
      return "TEACHER";
    case 4:
      return "ADMIN";
    default:
      return null;
  }
}
