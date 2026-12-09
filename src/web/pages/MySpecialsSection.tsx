/**
 * ホームに出す、自分の特別授業
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { formatDateTime } from "../format";
import { Card, Notice, SmallButton } from "../ui";
import type { MySpecialDto } from "../../shared/special-types";
import { jstHHMM } from "../../shared/time";
import { StarIcon, VideoIcon } from "../icons";

/** ホーム: 自分の特別授業（無ければ何も出さない）。生徒は始まる前まで欠席を連絡できる */
export function MySpecialsSection({ role }: { role: "STUDENT" | "TEACHER" }) {
  const [lessons, setLessons] = useState<MySpecialDto[] | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const load = useCallback(() => {
    api.specials
      .mine()
      .then((v) => setLessons(v.lessons))
      .catch(() => setLessons([]));
  }, []);
  useEffect(load, [load]);

  if (!lessons || lessons.length === 0) return null;

  const report = async (l: MySpecialDto) => {
    if (!confirm(`${formatDateTime(l.startAt)} の特別授業「${l.title}」を欠席しますか？`)) return;
    try {
      await api.specials.reportAbsence(l.id);
      setMsg({ text: "欠席を連絡しました", err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
    load();
  };

  return (
    <div>
      <h2 className="mb-2 pt-2 text-sm font-semibold text-slate-500">特別授業</h2>
      {msg && (
        <div className="mb-2">
          <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>
        </div>
      )}
      <div className="space-y-2">
        {lessons.map((l) => (
          <Card key={l.id}>
            <div className="flex items-start justify-between gap-2">
              <div className={l.cancelled || l.absent ? "text-slate-400" : ""}>
                <div className="text-xs text-slate-500">{formatDateTime(l.startAt).replace(/\s?\d{2}:\d{2}$/, "")}</div>
                <div className="text-lg font-bold">
                  {jstHHMM(l.startAt)}〜{jstHHMM(l.endAt)}
                </div>
                <div className="text-sm">
                  <StarIcon className="mr-1 inline align-[-2px] text-violet-600" />
                  {l.title}
                  {l.subjectName && <span className="ml-2 text-slate-500">{l.subjectName}</span>}
                </div>
              </div>
              {l.cancelled ? (
                <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">取消</span>
              ) : l.absent ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">欠席</span>
              ) : (
                <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700">特別授業</span>
              )}
            </div>
            {l.note && <p className="mt-2 whitespace-pre-line rounded-lg bg-slate-50 p-2 text-sm text-slate-700">{l.note}</p>}
            {l.students && (
              <p className="mt-2 text-xs text-slate-500">
                対象の生徒（{l.students.filter((s) => !s.absent).length}人）:{" "}
                {l.students.map((s) => (s.absent ? `${s.name}（欠席）` : s.name)).join("、")}
              </p>
            )}
            {l.room && l.room.state !== "closed" && (
              <div className="mt-3">
                {l.room.state === "open" ? (
                  <Link to={`/special/${l.id}`} className="flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 font-bold text-white hover:bg-violet-700">
                    <VideoIcon className="text-xl" /> 特別授業のルームに入る
                  </Link>
                ) : (
                  <p className="rounded-xl bg-slate-50 px-3 py-2 text-center text-xs text-slate-500">ルームには {jstHHMM(l.room.opensAt)} から入れます</p>
                )}
              </div>
            )}
            {role === "STUDENT" && l.canReportAbsence && (
              <div className="mt-3 flex justify-end border-t border-slate-100 pt-3">
                <SmallButton variant="secondary" onClick={() => report(l)}>
                  欠席を連絡する
                </SmallButton>
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
