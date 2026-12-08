/**
 * マイページ: 自分の情報の表示と変更（生年月日。生徒は学校・学年・目標なども）。メールアドレスの変更は email-change.ts
 */
import type { Db } from "../db.js";
import { AppError } from "../errors.js";
import { birthDateToYmd, parseBirthDate, ymdToDate } from "../../shared/birthdate.js";
import {
  normalizeStudentField,
  STUDENT_FIELD_KEYS,
  STUDENT_FIELD_LABEL,
  STUDENT_FIELD_MAX,
  type MyProfile,
  type MyProfileUpdate,
  type StudentFields,
} from "../../shared/profile-types.js";
import { pendingEmailChange } from "./email-change.js";

/** 生徒の項目をそろえる（無い項目は空文字） */
function studentFields(p: Partial<StudentFields> | null | undefined): StudentFields {
  return Object.fromEntries(STUDENT_FIELD_KEYS.map((k) => [k, p?.[k] ?? ""])) as unknown as StudentFields;
}

/** マイページに出す自分の情報（生徒・講師） */
export async function getProfile(db: Db, userId: string, now: Date): Promise<MyProfile> {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    include: { student: true, emailVerification: true },
  });
  return {
    role: user.role as MyProfile["role"],
    loginCode: user.loginCode,
    familyName: user.familyName,
    givenName: user.givenName,
    familyNameKana: user.familyNameKana,
    givenNameKana: user.givenNameKana,
    birthDate: birthDateToYmd(user.birthDate),
    email: user.email ?? "",
    student: user.role === "STUDENT" ? studentFields(user.student) : null,
    pendingEmail: pendingEmailChange(user.emailVerification, now),
  };
}

/**
 * 自分の情報を変える。生徒・講師とも生年月日（次のログインから新しい生年月日を使う）。
 * 生徒は学校・学年・文理・志望校・部活・目標も。コード・名前・ふりがな・メールアドレスはここでは変えない
 */
export async function updateProfile(db: Db, user: { id: string; role: string }, input: MyProfileUpdate) {
  const birthDate = parseBirthDate(input.birthDate);
  if (!birthDate) throw new AppError("生年月日を読めません（例: 20080415）", 400, "INVALID_BIRTH_DATE");
  let fields: StudentFields | null = null;
  if (user.role === "STUDENT" && input.student) {
    const given = input.student;
    fields = studentFields(Object.fromEntries(STUDENT_FIELD_KEYS.map((k) => [k, normalizeStudentField(k, given[k])])));
    const errors = STUDENT_FIELD_KEYS.filter((k) => fields![k].length > STUDENT_FIELD_MAX[k]).map(
      (k) => `${STUDENT_FIELD_LABEL[k]}は${STUDENT_FIELD_MAX[k]}文字までにしてください`,
    );
    if (errors.length) throw new AppError(errors.join("\n"), 400, "INVALID_INPUT");
  }
  await db.user.update({
    where: { id: user.id },
    data: {
      birthDate: ymdToDate(birthDate),
      ...(fields ? { student: { upsert: { create: fields, update: fields } } } : {}),
    },
  });
}
