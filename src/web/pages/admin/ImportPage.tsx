/**
 * 管理者: CSV 取り込み（確かめてから取り込む）
 */
import { useState } from "react";
import { api } from "../../api";
import { Card, Notice, SmallButton } from "../../ui";
import type { CsvImportResult, CsvKind } from "../../../shared/admin-types";
import { formatBirthDate } from "../../../shared/birthdate";

const COLUMNS: Record<CsvKind, string> = {
  students: "A: ID（3桁） / B: 姓 / C: 名 / D: ふりがな（みょうじ） / E: ふりがな（なまえ） / F: メール / G: 文理 / H: 学校 / I: 学年 / J: 生年月日（任意）",
  teachers: "A: ID（2桁） / B: メール / C: 姓 / D: 名 / E: ふりがな（みょうじ） / F: ふりがな（なまえ） / G: 生年月日（任意）",
};

export function ImportPage() {
  const [kind, setKind] = useState<CsvKind>("students");
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    setResult(null);
    setError(null);
    if (!file) return;
    setFileName(file.name);
    const text = await file.text(); // UTF-8 として読む
    setCsv(text);
    await run(text, false);
  }

  async function run(text: string, commit: boolean) {
    setBusy(true);
    try {
      setResult(await api.admin.importCsv(kind, text, commit));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const label = kind === "students" ? "生徒" : "講師";

  return (
    <div className="space-y-4">
      <Card>
        <h3 className="mb-3 font-bold">CSVの取り込み</h3>
        <div className="mb-3 flex gap-2">
          {(["students", "teachers"] as CsvKind[]).map((k) => (
            <SmallButton
              key={k}
              variant={kind === k ? "primary" : "secondary"}
              onClick={() => {
                setKind(k);
                setResult(null);
                setCsv(null);
                setFileName("");
              }}
            >
              {k === "students" ? "生徒" : "講師"}
            </SmallButton>
          ))}
        </div>
        <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>
            <strong>旧システムからの移行用</strong>です。新しく入った生徒・講師は「生徒・講師」のタブから1人ずつ登録してください。
          </li>
          <li>旧システムのCSV（UTF-8）を選んでください。1行目は見出しとして読み飛ばします。</li>
          <li>メールアドレスが空の行は取り込めません（通知の宛先に必要です）。</li>
          <li>列: {COLUMNS[kind]}</li>
          <li>すでにあるIDは上書きします（ログインの状態はそのまま。生年月日が空の行は今の生年月日を残します）。</li>
          <li>生年月日は空でかまいません。空の人は、本人が初回登録（ひらがなの名前で本人確認）で生年月日を入れます。</li>
          <li>まず内容を確認し、エラーがなければ「取り込む」を押してください。</li>
        </ul>
        <label className="inline-block cursor-pointer rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">
          {label}のCSVを選ぶ
          <input
            key={kind}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </label>
        {fileName && <span className="ml-3 text-sm text-slate-600">{fileName}</span>}
      </Card>

      {error && <Notice kind="error">{error}</Notice>}

      {result && (
        <Card>
          {result.applied ? (
            <Notice>
              取り込みました（追加 {result.created}人、上書き {result.updated}人）
            </Notice>
          ) : result.errorCount > 0 ? (
            <Notice kind="error">エラーが {result.errorCount} 行あります。CSVを直してから、もう一度選んでください。</Notice>
          ) : (
            <div className="flex items-center justify-between">
              <p className="text-sm">
                {result.rows.length}行を確認しました（追加 {result.rows.filter((r) => r.action === "create").length}人、上書き{" "}
                {result.rows.filter((r) => r.action === "update").length}人）。
              </p>
              <SmallButton disabled={busy || !csv} onClick={() => csv && run(csv, true)}>
                取り込む
              </SmallButton>
            </div>
          )}
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2">行</th>
                <th>ID</th>
                <th>名前</th>
                <th>ふりがな</th>
                <th>メール</th>
                <th>生年月日</th>
                {kind === "students" && <th>学年</th>}
                <th>扱い</th>
                <th>確認</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r) => (
                <tr key={r.line} className={`border-b border-slate-100 ${r.errors.length ? "bg-red-50" : ""}`}>
                  <td className="py-2 text-slate-500">{r.line || "-"}</td>
                  <td className="font-mono">{r.input.loginCode}</td>
                  <td>
                    {r.input.familyName} {r.input.givenName}
                  </td>
                  <td className="text-slate-500">
                    {r.input.familyNameKana} {r.input.givenNameKana}
                  </td>
                  <td>{r.input.email}</td>
                  <td className="whitespace-nowrap">{/^\d{4}-\d{2}-\d{2}$/.test(r.input.birthDate) ? formatBirthDate(r.input.birthDate) : r.input.birthDate}</td>
                  {kind === "students" && <td>{r.input.grade}</td>}
                  <td>{r.action === "create" ? "追加" : "上書き"}</td>
                  <td className="text-xs">
                    {r.errors.map((e) => (
                      <div key={e} className="text-red-700">
                        {e}
                      </div>
                    ))}
                    {r.warnings.map((w) => (
                      <div key={w} className="text-amber-700">
                        {w}
                      </div>
                    ))}
                    {r.errors.length + r.warnings.length === 0 && <span className="text-green-700">OK</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
