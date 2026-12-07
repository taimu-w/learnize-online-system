import type { Db } from "../db.js";
import type { UserInput } from "../../shared/admin-types.js";
import { parseBirthDate, ymdToDate } from "../../shared/birthdate.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 生徒・講師の入力を確かめる。errors があれば登録できない。warnings は登録できるが注意。
 * 生年月日は、画面からの登録・編集では必須（requireBirthDate）。CSVでは空でもよい（警告だけ。入れるまでログインできない）
 */
export function validateUserInput(role: "STUDENT" | "TEACHER", input: UserInput, opts: { requireBirthDate?: boolean } = {}) {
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
  if (!input.birthDate) {
    if (opts.requireBirthDate) errors.push("生年月日が空です（ログインに使います）");
    else warnings.push("生年月日が空です（入れるまでログインできません）");
  } else if (!/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate)) {
    errors.push(`生年月日「${input.birthDate}」を読めません（例: 2008/04/15）`);
  }
  return { errors, warnings };
}

/** CSV に無い項目（志望校・部活・目標）。入っているものだけ返す（無いものは今の値を変えない） */
function extra(input: UserInput) {
  const out: Pick<UserInput, "firstChoiceSchool" | "secondChoiceSchool" | "club" | "goal"> = {};
  for (const k of ["firstChoiceSchool", "secondChoiceSchool", "club", "goal"] as const) {
    // 目標は文章なので、全角・半角をそろえない
    if (input[k] !== undefined) out[k] = k === "goal" ? input[k]!.trim() : input[k]!.normalize("NFKC").trim();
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
