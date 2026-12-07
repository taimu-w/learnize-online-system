import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime, formatWeek } from "../format";
import { cellClass, SlotGrid } from "../SlotGrid";
import { Button, Card, Notice, SmallButton } from "../ui";
import type { StudentSubmissionView } from "../../shared/submission-types";

/** 生徒の予定の提出（スマホ・タブレット） */
export function StudentSubmitPage() {
  const [view, setView] = useState<StudentSubmissionView | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isOff, setIsOff] = useState(false);
  const [requests, setRequests] = useState<Record<string, number>>({});
  const [messageToAdmin, setMessageToAdmin] = useState("");
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.student
      .submission()
      .then((v) => {
        setView(v);
        setSelected(new Set(v.current.slots));
        setIsOff(v.current.isOff);
        setRequests(v.current.requests);
        setMessageToAdmin(v.current.messageToAdmin);
      })
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(load, [load]);

  if (!view) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-slate-500">読み込み中…</p>;
  const editable = view.canEdit;
  const available = new Set(view.availableSlots);

  function toggle(startAt: string) {
    if (!editable || !available.has(startAt)) return;
    const next = new Set(selected);
    if (next.has(startAt)) next.delete(startAt);
    else next.add(startAt);
    setSelected(next);
  }

  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      await api.student.save({ weekStart: view!.weekStart, isOff, messageToAdmin, slots: [...selected], requests });
      setMsg({ text: "提出しました", err: false });
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">予定の提出</h2>
        <p className="text-sm text-slate-600">{formatWeek(view.weekStart)}</p>
      </div>

      <Card>
        <p className="text-sm">
          提出期間: {formatDateTime(view.openAt)} 〜 <strong>{formatDateTime(view.deadline)}</strong>
        </p>
        <p className="mt-1 text-sm">
          {view.submittedAt ? (
            <span className="text-emerald-700">提出済み（{formatDateTime(view.submittedAt)}）。締め切りまでは直せます</span>
          ) : (
            <span className="text-amber-700">まだ提出していません</span>
          )}
        </p>
        {view.lockedReason && (
          <div className="mt-3">
            <Notice kind={view.isOffByAdmin ? "info" : "error"}>{view.lockedReason}</Notice>
          </div>
        )}
      </Card>

      {!view.isOffByAdmin && (
        <>
          {view.messages.length > 0 && (
            <Card>
              <h3 className="mb-2 font-bold">講師からのメッセージ</h3>
              <ul className="space-y-2 text-sm">
                {view.messages.map((m, i) => (
                  <li key={i} className="rounded-lg bg-sky-50 px-3 py-2">
                    {m}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <label className="flex items-center gap-2 text-base font-semibold">
              <input type="checkbox" className="h-5 w-5" checked={isOff} disabled={!editable} onChange={(e) => setIsOff(e.target.checked)} />
              今週は休み
            </label>
          </Card>

          {!isOff && (
            <>
              <Card>
                <h3 className="mb-2 font-bold">リフレクションの希望回数（週）</h3>
                {view.subjects.length === 0 && <p className="text-sm text-slate-500">受講している教科がありません。塾長に連絡してください。</p>}
                <div className="space-y-2">
                  {view.subjects.map((s) => (
                    <div key={s.id} className="flex items-center justify-between">
                      <span>{s.name}</span>
                      <div className="flex items-center gap-2">
                        {Array.from({ length: view.maxWeeklyPerSubject + 1 }, (_, n) => (
                          <button
                            key={n}
                            type="button"
                            disabled={!editable}
                            aria-label={`${s.name} ${n}回`}
                            onClick={() => setRequests({ ...requests, [s.id]: n })}
                            className={`h-10 w-10 rounded-full text-sm font-semibold ${
                              (requests[s.id] ?? 0) === n ? "bg-sky-600 text-white" : "bg-white ring-1 ring-slate-300"
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card>
                <h3 className="mb-1 font-bold">行ける時間</h3>
                <p className="mb-2 text-xs text-slate-500">行ける時間をすべてタップしてください（青が選んだ時間）。灰色の時間は選べません。</p>
                {view.availableSlots.length === 0 ? (
                  <p className="text-sm text-slate-500">今のところ選べる時間がありません。</p>
                ) : (
                  <SlotGrid
                    slots={view.allSlots}
                    renderCell={(s) => {
                      const can = available.has(s.startAt);
                      const on = selected.has(s.startAt);
                      return (
                        <button
                          type="button"
                          aria-label={`${s.dateKey} ${s.time}`}
                          aria-pressed={on}
                          className={cellClass(!can ? "disabled" : on ? "on" : "empty")}
                          disabled={!can || !editable}
                          onClick={() => toggle(s.startAt)}
                        >
                          {!can ? "" : on ? "○" : ""}
                        </button>
                      );
                    }}
                  />
                )}
                {editable && view.previousSlots.length > 0 && (
                  <div className="mt-3">
                    <SmallButton variant="secondary" onClick={() => setSelected(new Set(view.previousSlots))}>
                      前の週と同じ時間を選ぶ
                    </SmallButton>
                  </div>
                )}
              </Card>
            </>
          )}

          <Card>
            <h3 className="mb-2 font-bold">塾長へのメッセージ（任意）</h3>
            <textarea
              className="w-full rounded-md border border-slate-300 p-2 text-sm"
              rows={2}
              value={messageToAdmin}
              disabled={!editable}
              onChange={(e) => setMessageToAdmin(e.target.value)}
            />
          </Card>
        </>
      )}

      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      {editable && (
        <Button onClick={submit} disabled={busy}>
          {view.submittedAt ? "変更を提出する" : "提出する"}
        </Button>
      )}
    </div>
  );
}
