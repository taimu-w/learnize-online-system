/** 勤怠の CSV（明細・講師ごとの合計）。Excel で開けるよう、BOM 付きの UTF-8・改行は CRLF */
import { formatMinutes, type AttendanceRule, type AttendanceView } from "../../shared/attendance-types.js";
import { jstHHMM, toJst } from "../../shared/time.js";

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Excel で開いても文字化けしないよう、先頭に BOM を付けた UTF-8 */
const toCsv = (rows: (string | number)[][]) => "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
// CSV の表の言葉（画面より短い）
const EXTENSION_SOURCE_LABEL = { ROOM: "ルーム", TEACHER: "講師の入力" } as const;
const KIND_LABEL = { REFLECTION: "リフレクション", SPECIAL: "特別授業", MANUAL: "手動追加" } as const;
const STATUS_LABEL = { CONFIRMED: "確定", ABSENT: "欠席", CANCELLED: "取消" } as const;
const RULE_LABEL: Record<AttendanceRule, string> = {
  DONE: "実施",
  LATE_ABSENCE: "直前の欠席（減らさない）",
  SPECIAL_ABSENCE: "特別授業の欠席（減らさない）",
  EARLY_ABSENCE: "欠席（減らす）",
  CANCELLED: "取消（減らす）",
};

/** 明細（授業1行ずつ） */
export function detailCsv(v: AttendanceView): string {
  return toCsv([
    ["日付", "開始", "予定終了", "実際の開始", "開始の遅れ（分）", "実際の終了", "延長の記録", "講師コード", "講師", "生徒コード", "生徒", "教科", "種類", "状態", "勤怠の扱い", "予定の分", "延長の分", "自動の分", "管理者の修正（分）", "勤怠の分", "修正の理由"],
    ...v.rows.map((r) => [
      toJst(new Date(r.startAt)).dateKey,
      jstHHMM(r.startAt),
      jstHHMM(r.endAt),
      r.actualStartAt ? jstHHMM(r.actualStartAt) : "",
      r.delayMinutes || "",
      r.actualEndAt ? jstHHMM(r.actualEndAt) : "",
      r.extensionSource ? EXTENSION_SOURCE_LABEL[r.extensionSource] : "",
      r.teacherCode,
      r.teacherName,
      r.studentCode,
      r.studentName,
      r.subjectName,
      KIND_LABEL[r.kind],
      STATUS_LABEL[r.status],
      RULE_LABEL[r.rule],
      r.scheduledMinutes,
      r.extensionMinutes,
      r.autoMinutes,
      r.adminMinutes ?? "",
      r.minutes,
      r.adminReason,
    ]),
  ]);
}

/** 講師ごとの合計 */
export function summaryCsv(v: AttendanceView): string {
  return toCsv([
    ["期間", "講師コード", "講師", "授業の数", "勤怠の分", "勤怠の時間", "延長の分", "管理者の修正の数"],
    ...v.totals.map((t) => [
      `${v.from}〜${v.to}`,
      t.teacherCode,
      t.teacherName,
      t.lessonCount,
      t.minutes,
      formatMinutes(t.minutes),
      t.extensionMinutes,
      t.adminEditCount,
    ]),
  ]);
}
