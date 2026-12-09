/**
 * 利用者（生徒・講師）の入力の整え方・確認・登録（管理画面の手入力と CSV 取り込みで共通）
 */
import type { Db } from "../db.js";
import type { UserInput } from "../../shared/admin-types.js";
import { EMAIL_RE } from "../../shared/email.js";
import { parseBirthDate, ymdToDate } from "../../shared/birthdate.js";
import { DATE_KEY_RE } from "../../shared/time.js";
import { normalizeStudentField } from "../../shared/profile-types.js";

/**
 * 生徒・講師の入力を確かめる。errors があれば登録できない。warnings は登録できるが注意。
 * 生年月日は空でよい（本人が初回登録で入れる）。入っていれば、初回登録なしでその生年月日でログインできる
 */
/**
 * 入力のチェック。メールアドレスは CSV 取り込みでは必須（requireEmail）。
 * 手動の追加・編集では空でよい（本人が初回ログインで、確認コードで確かめて登録する）
 */
export function validateUserInput(role: "STUDENT" | "TEACHER", input: UserInput, { requireEmail = true } = {}) {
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
  if (!input.email) {
    if (requireEmail) errors.push("メールアドレスが空です（通知の宛先に必要です）");
  } else if (!EMAIL_RE.test(input.email)) errors.push("メールアドレスの形が正しくありません");
  if (input.birthDate && !DATE_KEY_RE.test(input.birthDate)) {
    errors.push(`生年月日「${input.birthDate}」を読めません（例: 2008/04/15）`);
  }
  return { errors, warnings };
}

/** CSV に無い項目（志望校・部活・目標）。入っているものだけ返す（無いものは今の値を変えない） */
function extra(input: UserInput) {
  const out: Pick<UserInput, "firstChoiceSchool" | "secondChoiceSchool" | "club" | "goal"> = {};
  for (const k of ["firstChoiceSchool", "secondChoiceSchool", "club", "goal"] as const) {
    if (input[k] !== undefined) out[k] = normalizeStudentField(k, input[k]!);
  }
  return out;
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
    // 読めれば "YYYY-MM-DD" にそろえる。読めなければそのまま残し、validateUserInput でエラーにする
    birthDate: parseBirthDate(t(input.birthDate)) ?? t(input.birthDate),
    track: t(input.track),
    school: t(input.school),
    grade: t(input.grade),
    ...extra(input),
  };
}

/**
 * 登録または上書き（ログインの状態は変えない）。
 * 上書きで生年月日が空のときは、今の生年月日を残す（生年月日の列のない古いCSVで消さないため）
 */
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
  const birthDate = input.birthDate ? ymdToDate(input.birthDate) : undefined;
  const profile = { track: input.track ?? "", school: input.school ?? "", grade: input.grade ?? "", ...extra(input) };
  return db.user.upsert({
    where: { loginCode: input.loginCode },
    create: {
      role,
      loginCode: input.loginCode,
      ...common,
      birthDate: birthDate ?? null,
      ...(role === "STUDENT" ? { student: { create: profile } } : {}),
    },
    update: {
      ...common,
      ...(birthDate ? { birthDate } : {}),
      ...(role === "STUDENT" ? { student: { upsert: { create: profile, update: profile } } } : {}),
    },
  });
}
