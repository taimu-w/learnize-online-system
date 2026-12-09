/**
 * 生年月日の読み取りと表示。生徒・講師はコード＋生年月日でログインする。
 * 値は "YYYY-MM-DD"（日付だけ。時刻・時差は持たない）で受け渡す。
 */

/**
 * いろいろな書き方の生年月日を "YYYY-MM-DD" にする。読めなければ null。
 * 受け付ける形: 20080415 / 2008-04-15 / 2008/4/15 / 2008.4.15 / 2008年4月15日（全角数字も可）
 */
export function parseBirthDate(input: string): string | null {
  const s = input.normalize("NFKC").replace(/\s/g, "");
  if (!s) return null;
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (!m) m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null; // 2月30日など
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "YYYY-MM-DD" → 「2008年4月15日」 */
export function formatBirthDate(ymd: string | null | undefined): string {
  if (!ymd) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  return `${y}年${m}月${d}日`;
}

/** DB の Date（UTC の0時で入っている）→ "YYYY-MM-DD" */
export function birthDateToYmd(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

/** "YYYY-MM-DD" → DB に入れる Date（UTC の0時） */
export function ymdToDate(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}
