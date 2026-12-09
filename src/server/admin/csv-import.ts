/**
 * 管理者の管理画面: 旧システムのCSV（生徒・講師）の取り込み。確かめてから取り込む（プレビュー → 確定）
 */
import { parse } from "csv-parse/sync";
import type { Db } from "../db.js";
import type { CsvImportResult, CsvKind, CsvPreviewRow, UserInput } from "../../shared/admin-types.js";
import { normalizeInput, upsertUser, validateUserInput } from "./users.js";

/**
 * 旧システムのCSVの列（1行目は見出し、2行目以降がデータ）
 * 生徒: A ID / B 姓 / C 名 / D ふりがな(みょうじ) / E ふりがな(なまえ) / F メール / G 文理 / H 学校 / I 学年 / J 生年月日
 * 講師: A ID / B メール / C 姓 / D 名 / E ふりがな(みょうじ) / F ふりがな(なまえ) / G 生年月日
 * 生年月日は旧システムに無いので最後の列に足す（任意）。空なら本人が初回登録で入れる。入っていれば初回登録なしでログインできる
 */
function rowToInput(kind: CsvKind, r: string[]): UserInput {
  const c = (i: number) => r[i] ?? "";
  if (kind === "students") {
    return {
      loginCode: c(0),
      familyName: c(1),
      givenName: c(2),
      familyNameKana: c(3),
      givenNameKana: c(4),
      email: c(5),
      track: c(6),
      school: c(7),
      grade: c(8),
      birthDate: c(9),
    };
  }
  return {
    loginCode: c(0),
    email: c(1),
    familyName: c(2),
    givenName: c(3),
    familyNameKana: c(4),
    givenNameKana: c(5),
    birthDate: c(6),
  };
}

export function parseCsv(text: string): string[][] {
  return parse(text, {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: true,
    trim: true,
  }) as string[][];
}

/** ファイル全体のエラー（読めない・データが無い）。行番号 0 の1行として返す */
function fileError(message: string): CsvImportResult {
  return {
    rows: [{ line: 0, action: "create", input: normalizeInput({} as UserInput), errors: [message], warnings: [] }],
    errorCount: 1,
    applied: false,
    created: 0,
    updated: 0,
  };
}

/**
 * CSVを確かめ、commit が true でエラーが0件なら取り込む。
 * 既にあるIDは上書き（ログインの状態は変えない。生年月日が空なら今の値を残す）。
 */
export async function importCsv(db: Db, kind: CsvKind, text: string, commit: boolean): Promise<CsvImportResult> {
  const role = kind === "students" ? "STUDENT" : "TEACHER";
  let records: string[][];
  try {
    records = parseCsv(text);
  } catch (e) {
    return fileError(`CSVを読めませんでした: ${(e as Error).message}`);
  }

  const dataRows = records.slice(1); // 1行目は見出し
  const existing = await db.user.findMany({ select: { loginCode: true, role: true } });
  const existingRole = new Map(existing.map((u) => [u.loginCode, u.role]));
  const seen = new Map<string, number>();

  const rows: CsvPreviewRow[] = [];
  dataRows.forEach((r, i) => {
    const line = i + 2;
    if (r.every((cell) => cell === "")) return;
    const input = normalizeInput(rowToInput(kind, r));
    const { errors, warnings } = validateUserInput(role, input);
    const dup = seen.get(input.loginCode);
    if (dup) errors.push(`ID ${input.loginCode} が ${dup} 行目と重なっています`);
    else seen.set(input.loginCode, line);
    const current = existingRole.get(input.loginCode);
    if (current && current !== role) errors.push(`ID ${input.loginCode} は別の役割で使われています`);
    rows.push({ line, action: current ? "update" : "create", input, errors, warnings });
  });

  const errorCount = rows.filter((r) => r.errors.length > 0).length;
  const result: CsvImportResult = { rows, errorCount, applied: false, created: 0, updated: 0 };
  if (rows.length === 0) return fileError("データの行がありません（1行目は見出しとして読み飛ばします）");
  if (!commit || errorCount > 0) return result;

  await db.$transaction(async (tx) => {
    for (const row of rows) await upsertUser(tx as Db, role, row.input);
  });
  result.applied = true;
  result.created = rows.filter((r) => r.action === "create").length;
  result.updated = rows.filter((r) => r.action === "update").length;
  return result;
}
