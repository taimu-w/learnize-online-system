import type { Db } from "../db.js";
import type { UserInput } from "../../shared/admin-types.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 生徒・講師の入力を確かめる。errors があれば登録できない。warnings は登録できるが注意 */
export function validateUserInput(role: "STUDENT" | "TEACHER", input: UserInput) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const digits = role === "STUDENT" ? 2 : 3;
  if (!new RegExp(`^[0-9]{${digits}}$`).test(input.loginCode)) {
    errors.push(`IDは${digits}桁の数字にしてください（例: ${role === "STUDENT" ? "01" : "101"}）`);
  }
  if (!input.familyName) errors.push("名前（姓）が空です");
  if (!input.givenName) errors.push("名前（名）が空です");
  if (!input.familyNameKana) errors.push("ふりがな（みょうじ）が空です");
  if (!input.givenNameKana) errors.push("ふりがな（なまえ）が空です");
  if (!input.email) errors.push("メールアドレスが空です（通知の宛先に必要です）");
  else if (!EMAIL_RE.test(input.email)) errors.push("メールアドレスの形が正しくありません");
  return { errors, warnings };
}

export function normalizeInput(input: UserInput): UserInput {
  const t = (s: string | undefined) => (s ?? "").normalize("NFKC").trim();
  return {
    loginCode: t(input.loginCode),
    familyName: t(input.familyName),
    givenName: t(input.givenName),
    familyNameKana: t(input.familyNameKana),
    givenNameKana: t(input.givenNameKana),
    email: t(input.email),
    track: t(input.track),
    school: t(input.school),
    grade: t(input.grade),
  };
}

/** 登録または上書き（パスワードと初回登録の状態は変えない） */
export async function upsertUser(db: Db, role: "STUDENT" | "TEACHER", input: UserInput) {
  const common = {
    familyName: input.familyName,
    givenName: input.givenName,
    familyNameKana: input.familyNameKana,
    givenNameKana: input.givenNameKana,
    email: input.email || null,
    // 管理者権限は講師だけ。指定がなければ変えない
    ...(role === "TEACHER" && input.isAdmin !== undefined ? { isAdmin: input.isAdmin } : {}),
  };
  const profile = { track: input.track ?? "", school: input.school ?? "", grade: input.grade ?? "" };
  return db.user.upsert({
    where: { loginCode: input.loginCode },
    create: {
      role,
      loginCode: input.loginCode,
      ...common,
      ...(role === "STUDENT" ? { student: { create: profile } } : {}),
    },
    update: {
      ...common,
      ...(role === "STUDENT" ? { student: { upsert: { create: profile, update: profile } } } : {}),
    },
  });
}
