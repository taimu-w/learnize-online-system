/**
 * 自動調整（画面・DBに依存しない純粋な処理）の入口。使う側はここから import する
 */
export * from "./types.js";
export { autoSchedule, summarize } from "./solve.js";
export { checkHardRules } from "./check.js";
