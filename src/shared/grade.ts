/**
 * 学年の自動更新（毎年4月）。
 * 値は「高校1年」のような形。中学1年〜中学3年 → 高校1年〜高校3年 → 既卒生 と上げる。
 * 既卒生はそのまま。それ以外の値（形が違うもの）は変えない（塾長が確認する）。
 * ※この解釈はユーザー確認待ち（docs/open-questions.md Q4）
 */
export const GRADE_ORDER = ["中学1年", "中学2年", "中学3年", "高校1年", "高校2年", "高校3年", "既卒生"] as const;

export type PromoteResult = { next: string; changed: boolean; unknown: boolean };

export function promoteGrade(grade: string): PromoteResult {
  const g = grade.normalize("NFKC").trim();
  const i = GRADE_ORDER.indexOf(g as (typeof GRADE_ORDER)[number]);
  if (i < 0) return { next: grade, changed: false, unknown: g !== "" };
  const next = GRADE_ORDER[Math.min(i + 1, GRADE_ORDER.length - 1)]!;
  return { next, changed: next !== g, unknown: false };
}
