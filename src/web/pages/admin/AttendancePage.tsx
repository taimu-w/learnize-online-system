import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { formatDateTime } from "../../format";
import { Card, Notice, SmallButton, TextInput } from "../../ui";
import { ATTENDANCE_RULE_LABEL, formatMinutes, type AttendanceRow, type AttendanceView } from "../../../shared/attendance-types";
import { addDays, toJst } from "../../../shared/time";
import { monthOf, shiftMonth } from "../TeacherAttendancePage";

const hhmm = (iso: string) => {
  const p = toJst(new Date(iso));
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};
const monthPeriod = (month: string) => ({ from: `${month}-01`, to: addDays(`${shiftMonth(month, 1)}-01`, -1) });

/** 塾長: 講師の勤怠。期間で集計し、直し（理由必須）と CSV 出力ができる */
export function AttendancePage() {
  const thisMonth = monthOf(new Date());
  const [period, setPeriod] = useState(() => monthPeriod(shiftMonth(thisMonth, -1)));
  const [teacherFilter, setTeacherFilter] = useState("");
  const [v, setV] = useState<AttendanceView | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const load = useCallback(() => {
    api.admin
      .attendance(period.from, period.to)
      .then(setV)
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, [period]);
  useEffect(load, [load]);

  const rows = v?.rows.filter((r) => !teacherFilter || r.teacherId === teacherFilter) ?? [];
  return (
    <div className="space-y-4">
      <Card>
        <h3 className="mb-3 font-bold">期間</h3>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <TextInput type="date" value={period.from} onChange={(e) => e.target.value && setPeriod({ ...period, from: e.target.value })} />
          <span>〜</span>
          <TextInput type="date" value={period.to} onChange={(e) => e.target.value && setPeriod({ ...period, to: e.target.value })} />
          <SmallButton variant="secondary" onClick={() => setPeriod(monthPeriod(shiftMonth(thisMonth, -1)))}>
            前月
          </SmallButton>
          <SmallButton variant="secondary" onClick={() => setPeriod(monthPeriod(thisMonth))}>
            今月
          </SmallButton>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <a className="rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white" href={api.admin.attendanceCsvUrl(period.from, period.to, "summary")}>
            CSV（講師ごとの合計）
          </a>
          <a className="rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white" href={api.admin.attendanceCsvUrl(period.from, period.to, "detail")}>
            CSV（授業ごとの明細）
          </a>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          勤怠は、開始した「確定・欠席・取消」の授業から自動で計算します（予定の時間＋講師が入れた延長）。開始1時間より前の欠席連絡と取消は0分、1時間を切った欠席と特別授業の欠席は減らしません。
        </p>
      </Card>
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      {v && (
        <Card>
          <h3 className="mb-3 font-bold">講師ごとの合計</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2">講師</th>
                <th className="text-right">授業の数</th>
                <th className="text-right">勤怠</th>
                <th className="text-right">うち延長</th>
                <th className="text-right">塾長の修正</th>
              </tr>
            </thead>
            <tbody>
              {v.totals.map((t) => (
                <tr key={t.teacherId} className="border-b border-slate-100 last:border-0">
                  <td className="py-2">
                    {t.teacherCode} {t.teacherName}
                  </td>
                  <td className="text-right">{t.lessonCount}</td>
                  <td className="text-right font-bold">{formatMinutes(t.minutes)}</td>
                  <td className="text-right">{t.extensionMinutes}分</td>
                  <td className="text-right">{t.adminEditCount}件</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {v && (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">授業ごとの明細</h3>
            <select className="rounded-md border border-slate-300 px-2 py-1.5 text-sm" value={teacherFilter} onChange={(e) => setTeacherFilter(e.target.value)}>
              <option value="">すべての講師</option>
              {v.totals.map((t) => (
                <option key={t.teacherId} value={t.teacherId}>
                  {t.teacherName}
                </option>
              ))}
            </select>
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-slate-500">この期間の授業はありません</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="py-2">日時</th>
                  <th>講師</th>
                  <th>生徒・教科</th>
                  <th>扱い</th>
                  <th className="text-right">勤怠</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <AdminRow key={r.lessonId} r={r} onDone={(text, err) => (setMsg({ text, err }), err || load())} />
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </div>
  );
}

function AdminRow({ r, onDone }: { r: AttendanceRow; onDone: (text: string, err: boolean) => void }) {
  const [editing, setEditing] = useState(false);
  const [minutes, setMinutes] = useState(String(r.minutes));
  const [reason, setReason] = useState(r.adminReason);
  const save = async (m: number | null) => {
    try {
      await api.admin.setAttendance(r.lessonId, m, reason);
      setEditing(false);
      onDone(m === null ? "自動の計算に戻しました" : "勤怠を直しました", false);
    } catch (e) {
      onDone((e as Error).message, true);
    }
  };
  return (
    <>
      <tr className="border-b border-slate-100 align-top">
        <td className="whitespace-nowrap py-2 pr-2">
          {formatDateTime(r.startAt)}〜{hhmm(r.endAt)}
          {r.delayMinutes > 0 && r.actualStartAt && <div className="text-xs text-slate-600">{r.delayMinutes}分遅れて開始 {hhmm(r.actualStartAt)}（延長に数えない）</div>}
          {r.actualEndAt && r.extensionSource && (
            <div className="text-xs text-amber-700">
              実際の終了 {hhmm(r.actualEndAt)}（{r.extensionSource === "ROOM" ? "ルームの記録" : "講師の入力"}）
            </div>
          )}
        </td>
        <td className="pr-2">{r.teacherName}</td>
        <td className="pr-2">
          {r.studentName}
          <div className="text-xs text-slate-500">
            {r.subjectName}
            {r.kind === "SPECIAL" ? "・特別授業" : r.kind === "MANUAL" ? "・手動追加" : ""}
          </div>
        </td>
        <td className="pr-2 text-xs">
          {ATTENDANCE_RULE_LABEL[r.rule]}
          {r.adminMinutes !== null && <div className="text-sky-700">修正: {r.adminReason}（自動では{r.autoMinutes}分）</div>}
        </td>
        <td className={`whitespace-nowrap text-right font-bold ${r.minutes === 0 ? "text-slate-400" : ""}`}>{formatMinutes(r.minutes)}</td>
        <td className="pl-2 text-right">
          <button className="text-xs text-sky-700 underline" onClick={() => setEditing(!editing)}>
            直す
          </button>
        </td>
      </tr>
      {editing && (
        <tr className="border-b border-slate-100 bg-slate-50">
          <td colSpan={6} className="p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>勤怠</span>
              <TextInput type="number" min={0} max={1440} className="w-24" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
              <span>分</span>
              <TextInput className="min-w-64 flex-1" placeholder="直す理由（必須）" value={reason} onChange={(e) => setReason(e.target.value)} />
              <SmallButton onClick={() => save(Number(minutes))}>保存</SmallButton>
              {r.adminMinutes !== null && (
                <SmallButton variant="secondary" onClick={() => save(null)}>
                  自動に戻す
                </SmallButton>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
