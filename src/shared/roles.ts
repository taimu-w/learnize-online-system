/**
 * 役割。ログインコードの桁数で判別する（生徒2桁、講師3桁、管理アカウント4桁）。
 * 管理者は「管理者権限を持つ講師」（User.isAdmin）で、役割は TEACHER のまま。塾長は管理者のトップ（AppSettings.headAdminId）。
 * ADMIN は4桁の管理アカウント（授業をしない）と、ルームを見守る管理者の講師の「その場での立場」に使う
 */
export type Role = "STUDENT" | "TEACHER" | "ADMIN";

export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "生徒",
  TEACHER: "講師",
  ADMIN: "管理者",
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

/** 管理者として振る舞えるか: 4桁の管理アカウント、または管理者権限を持つ講師 */
export function canAdmin(user: { role: Role; isAdmin?: boolean }): boolean {
  return user.role === "ADMIN" || (user.role === "TEACHER" && user.isAdmin === true);
}

/**
 * 授業・特別授業のルームでの立場。その授業の講師なら TEACHER、生徒なら STUDENT、
 * どちらでもない管理者なら ADMIN（見守り。勤怠や講師の在室には数えない）。入れない人は null
 */
export function roleInRoom(
  user: { id: string; role: Role; isAdmin?: boolean },
  room: { teacherId: string; studentIds: string[] },
): Role | null {
  if (user.id === room.teacherId) return "TEACHER";
  if (room.studentIds.includes(user.id)) return "STUDENT";
  if (canAdmin(user)) return "ADMIN";
  return null;
}
