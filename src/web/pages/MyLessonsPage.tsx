import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime } from "../format";
import { Card, Notice, SmallButton } from "../ui";
import { MathText } from "../MathText";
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
      <h2 className="text-lg font-bold">授業の予定</h2>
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
