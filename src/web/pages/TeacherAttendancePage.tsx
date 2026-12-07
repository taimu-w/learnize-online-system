import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime } from "../format";
import { Card, Notice, SmallButton, TextInput } from "../ui";
import { ATTENDANCE_RULE_LABEL, formatMinutes, type AttendanceRow, type AttendanceView } from "../../shared/attendance-types";
import { toJst } from "../../shared/time";

const hhmm = (iso: string) => {
  const p = toJst(new Date(iso));
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};
export const monthOf = (d: Date) => toJst(d).dateKey.slice(0, 7);
export const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** 講師: 自分の勤怠（月ごと）。長引いた授業は実際の終了時刻を入れる */
export function TeacherAttendancePage() {
  const [month, setMonth] = useState(() => monthOf(new Date()));
  const [v, setV] = useState<AttendanceView | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const load = useCallback(() => {
    api.teacher
      .attendance(month)
      .then(setV)
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, [month]);
  useEffect(load, [load]);

  const total = v?.totals[0];
  const [y, m] = month.split("-").map(Number);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <SmallButton variant="secondary" onClick={() => setMonth(shiftMonth(month, -1))}>
          ← 前の月
        </SmallButton>
        <h2 className="text-lg font-bold">
          {y}年{m}月の勤怠
        </h2>
        <SmallButton variant="secondary" onClick={() => setMonth(shiftMonth(month, 1))}>
          次の月 →
        </SmallButton>
      </div>
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      {total && (
        <Card>
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-slate-600">合計（{total.lessonCount}コマ）</span>
            <span className="text-2xl font-bold">{formatMinutes(total.minutes)}</span>
          </div>
          {total.extensionMinutes > 0 && <p className="mt-1 text-right text-xs text-slate-500">うち延長 {total.extensionMinutes}分</p>}
        </Card>
      )}
      <p className="text-xs text-slate-500">
        授業が予定より長引いたときは、授業の後に「実際の終了時刻」を入れてください。勤怠に延長として入ります。塾長が直した授業は変えられません（塾長に連絡してください）。
      </p>
      {v && v.rows.length === 0 && (
        <Card>
          <p className="text-sm text-slate-500">この月の授業はまだありません。</p>
        </Card>
      )}
      {v?.rows.map((r) => (
        <Row key={r.lessonId} r={r} onSaved={(text) => (setMsg({ text, err: false }), load())} onError={(text) => setMsg({ text, err: true })} />
      ))}
    </div>
  );
}

function Row({ r, onSaved, onError }: { r: AttendanceRow; onSaved: (m: string) => void; onError: (m: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(r.actualEndAt ? hhmm(r.actualEndAt) : hhmm(r.endAt));
  const save = async (actualEnd: string | null) => {
    try {
      await api.teacher.setActualEnd(r.lessonId, actualEnd);
      setEditing(false);
      onSaved(actualEnd ? "実際の終了時刻を保存しました" : "予定どおりに戻しました");
    } catch (e) {
      onError((e as Error).message);
    }
  };
  const dim = r.minutes === 0 ? "text-slate-400" : "";
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div className={dim}>
          <div className="text-sm text-slate-500">{formatDateTime(r.startAt).replace(/\d{2}:\d{2}$/, "")}</div>
          <div className="font-bold">
            {hhmm(r.startAt)}〜{hhmm(r.endAt)}
            {r.actualEndAt && <span className="ml-1 text-sm font-semibold text-amber-700">→ {hhmm(r.actualEndAt)}まで</span>}
          </div>
          <div className="text-sm">
            {r.subjectName} {r.studentName}
          </div>
          <div className="mt-1 text-xs text-slate-500">{ATTENDANCE_RULE_LABEL[r.rule]}</div>
          {r.adminMinutes !== null && <div className="mt-1 text-xs text-sky-700">塾長が直しました: {r.adminReason}</div>}
        </div>
        <div className="shrink-0 text-right text-lg font-bold">{formatMinutes(r.minutes)}</div>
      </div>
      {r.teacherCanEdit &&
        (editing ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm">
            <span>実際の終了</span>
            <TextInput type="time" step={60} value={value} onChange={(e) => setValue(e.target.value)} />
            <SmallButton onClick={() => save(value)}>保存</SmallButton>
            {r.actualEndAt && (
              <SmallButton variant="secondary" onClick={() => save(null)}>
                予定どおり
              </SmallButton>
            )}
          </div>
        ) : (
          <div className="mt-3 border-t border-slate-100 pt-3">
            <button className="text-sm text-sky-700 underline" onClick={() => setEditing(true)}>
              {r.actualEndAt ? "実際の終了時刻を直す" : "長引いた（実際の終了時刻を入れる）"}
            </button>
          </div>
        ))}
    </Card>
  );
}
