import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { formatDateTime, formatWeek } from "../format";
import { CheckIcon, ChevronRightIcon } from "../icons";
import { Card, Notice, SmallButton, useFlash } from "../ui";
import { MathText } from "../MathText";
import { MySpecialsSection } from "./MySpecialsSection";
import type { MyLesson } from "../../shared/lesson-types";
import { toJst } from "../../shared/time";

const hhmm = (iso: string) => {
  const p = toJst(new Date(iso));
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};

function StatusBadge({ l }: { l: MyLesson }) {
  if (l.status === "ABSENT")
    return (
      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
        欠席{l.lateAbsence ? "（直前の連絡）" : ""}
      </span>
    );
  if (l.status === "CANCELLED") return <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">取消</span>;
  return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">確定</span>;
}

/** 生徒・講師: 確定した自分の授業（今日から4週間）。生徒は欠席を連絡できる */
export function MyLessonsPage({ role }: { role: "STUDENT" | "TEACHER" }) {
  const [lessons, setLessons] = useState<MyLesson[] | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const flash = useFlash();
  const load = useCallback(() => {
    (role === "STUDENT" ? api.student.lessons() : api.teacher.lessons())
      .then((v) => setLessons(v.lessons))
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, [role]);
  useEffect(load, [load]);

  const report = async (l: MyLesson) => {
    const late = l.pastAbsenceDeadline;
    const text =
      `${formatDateTime(l.startAt)} の${l.subjectName}を欠席しますか？\n\n欠席した分の振替はありません。` +
      (late ? "\n開始1時間を切っているので「直前の欠席」として記録されます。" : "");
    if (!confirm(text)) return;
    try {
      const r = await api.student.reportAbsence(l.id);
      setMsg({ text: r.late ? "欠席を連絡しました（直前の欠席）" : "欠席を連絡しました", err: false });
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
      load();
    }
  };

  if (!lessons) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-slate-500">読み込み中…</p>;

  const byDay = new Map<string, MyLesson[]>();
  for (const l of lessons) {
    const k = formatDateTime(l.startAt).replace(/\s?\d{2}:\d{2}$/, "");
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k)!.push(l);
  }

  return (
    <div className="space-y-4">
      {flash && <Notice kind="success">{flash}</Notice>}
      <SubmissionStatusCard role={role} />
      <MySpecialsSection role={role} />
      <h2 className="pt-2 text-sm font-semibold text-slate-500">確定した授業（4週間先まで）</h2>
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      {lessons.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-500">確定した授業はまだありません。塾長が日程を確定すると、ここに出ます。</p>
        </Card>
      ) : (
        [...byDay].map(([day, ls]) => (
          <div key={day}>
            <h3 className="mb-2 text-sm font-semibold text-slate-600">{day}</h3>
            <div className="space-y-2">
              {ls.map((l) => (
                <Card key={l.id}>
                  <div className="flex items-center justify-between gap-2">
                    <div className={l.status === "CONFIRMED" ? "" : "text-slate-400"}>
                      <div className="text-lg font-bold">
                        {hhmm(l.startAt)}〜{hhmm(l.endAt)}
                      </div>
                      <div className="text-sm">
                        {l.subjectName}
                        {l.partnerName && <span className="ml-2">{l.partnerName}</span>}
                      </div>
                    </div>
                    <StatusBadge l={l} />
                  </div>
                  {l.room && l.room.state !== "closed" && (
                    <div className="mt-3">
                      {l.room.state === "open" ? (
                        <Link to={`/room/${l.id}`} className="flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-3 font-bold text-white hover:bg-sky-700">
                          🎥 ルームに入る
                        </Link>
                      ) : (
                        <p className="rounded-xl bg-slate-50 px-3 py-2 text-center text-xs text-slate-500">ルームには {hhmm(l.room.opensAt)} から入れます</p>
                      )}
                    </div>
                  )}
                  {l.previousNote && (
                    <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm">
                      <div className="mb-1 text-xs font-semibold text-amber-800">
                        {role === "TEACHER" ? "前回の引き継ぎ" : "前回のできなかったところ"}（{formatDateTime(l.previousNote.lessonStartAt)}）
                      </div>
                      {l.previousNote.text ? <MathText text={l.previousNote.text} /> : <p className="text-slate-500">未記入</p>}
                    </div>
                  )}
                  {l.canReportAbsence && (
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <span className={`text-xs ${l.pastAbsenceDeadline ? "text-amber-700" : "text-slate-500"}`}>
                        {l.pastAbsenceDeadline
                          ? "開始1時間を切っています。欠席する場合は今すぐ連絡してください"
                          : `欠席の連絡は ${hhmm(l.absenceDeadline)} までにお願いします`}
                      </span>
                      <SmallButton variant="secondary" className="shrink-0 whitespace-nowrap" onClick={() => report(l)}>
                        欠席を連絡する
                      </SmallButton>
                    </div>
                  )}
                  {l.status === "ABSENT" && l.absenceReportedAt && (
                    <p className="mt-2 text-xs text-slate-500">連絡: {formatDateTime(l.absenceReportedAt)}</p>
                  )}
                </Card>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

/** ホームの上に出す「次の週の提出」の状況と、提出の画面への入り口 */
function SubmissionStatusCard({ role }: { role: "STUDENT" | "TEACHER" }) {
  const [v, setV] = useState<{ weekStart: string; submittedAt: string | null; deadline: string; canEdit: boolean; offByAdmin: boolean } | null>(null);
  useEffect(() => {
    const p =
      role === "STUDENT"
        ? api.student.submission().then((x) => ({ weekStart: x.weekStart, submittedAt: x.submittedAt, deadline: x.deadline, canEdit: x.canEdit, offByAdmin: x.isOffByAdmin }))
        : api.teacher.submission().then((x) => ({ weekStart: x.weekStart, submittedAt: x.submittedAt, deadline: x.deadline, canEdit: x.canEdit, offByAdmin: x.isOffByAdmin }));
    p.then(setV).catch(() => setV(null));
  }, [role]);
  if (!v) return null;
  const what = role === "STUDENT" ? "予定" : "シフト";
  const to = role === "STUDENT" ? "/student/submit" : "/teacher/shift";
  const done = !!v.submittedAt;
  const label = v.offByAdmin ? "今週はお休みです" : done ? `${what}は提出済みです` : `${what}をまだ提出していません`;
  const sub = v.offByAdmin ? "" : done ? (v.canEdit ? `締め切り ${formatDateTime(v.deadline)} までは直せます` : "") : `締め切り ${formatDateTime(v.deadline)}`;
  return (
    <Link
      to={to}
      className={`flex items-center gap-3 rounded-2xl p-4 shadow-sm ring-1 ${done || v.offByAdmin ? "bg-white ring-slate-200" : "bg-amber-50 ring-amber-200"}`}
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xl ${
          done ? "bg-emerald-100 text-emerald-700" : v.offByAdmin ? "bg-slate-100 text-slate-500" : "bg-amber-100 text-amber-700"
        }`}
      >
        {done ? <CheckIcon /> : "!"}
      </span>
      <span className="flex-1">
        <span className="block text-xs text-slate-500">{formatWeek(v.weekStart)}</span>
        <span className="block font-bold">{label}</span>
        {sub && <span className="block text-xs text-slate-600">{sub}</span>}
      </span>
      <ChevronRightIcon className="text-xl text-slate-400" />
    </Link>
  );
}
