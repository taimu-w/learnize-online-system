/**
 * 生徒の予定の提出の画面（行ける枠と希望の回数、「今週は休み」）
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { formatDateTime, formatDay, formatWeek } from "../format";
import { cellClass, SlotGrid, timeLeft, useLeaveGuard } from "../SlotGrid";
import { Button, Card, Notice, SmallButton } from "../ui";
import type { SlotDto, StudentSubmissionInput, StudentSubmissionView } from "../../shared/submission-types";

/** 変更があるかを比べるための形（枠は並べ替えてから比べる） */
const snapshot = (v: Omit<StudentSubmissionInput, "weekStart">) =>
  JSON.stringify({ ...v, slots: [...v.slots].sort(), requests: Object.entries(v.requests).sort() });

/** 生徒の予定の提出（スマホ・タブレット） */
export function StudentSubmitPage() {
  const [view, setView] = useState<StudentSubmissionView | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isOff, setIsOff] = useState(false);
  const [requests, setRequests] = useState<Record<string, number>>({});
  const [messageToAdmin, setMessageToAdmin] = useState("");
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  /** マウスでなぞるときに、最初のマスで決めた「選ぶ／外す」 */
  const paintOn = useRef(true);
  const navigate = useNavigate();

  const load = useCallback(() => {
    api.student
      .submission()
      .then((v) => {
        setView(v);
        setSaved(snapshot(v.current));
        setSelected(new Set(v.current.slots));
        setIsOff(v.current.isOff);
        setRequests(v.current.requests);
        setMessageToAdmin(v.current.messageToAdmin);
      })
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(load, [load]);
  const current = { isOff, messageToAdmin, slots: [...selected], requests };
  const dirty = !!view && view.canEdit && snapshot(current) !== saved;
  useLeaveGuard(dirty && !busy);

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

  /** 曜日・時刻の見出し: その中の選べる枠がすべて選ばれていれば外し、そうでなければすべて選ぶ */
  function toggleGroup(group: SlotDto[]) {
    if (!editable) return;
    const targets = group.filter((s) => available.has(s.startAt));
    if (targets.length === 0) return;
    const allOn = targets.every((s) => selected.has(s.startAt));
    const next = new Set(selected);
    targets.forEach((s) => (allOn ? next.delete(s.startAt) : next.add(s.startAt)));
    setSelected(next);
  }

  const paint = (startAt: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(startAt);
      else next.delete(startAt);
      return next;
    });
  const drag = editable
    ? {
        begin: (startAt: string) => {
          if (!available.has(startAt)) return false;
          paintOn.current = !selected.has(startAt);
          paint(startAt, paintOn.current);
          return true;
        },
        over: (startAt: string) => available.has(startAt) && paint(startAt, paintOn.current),
      }
    : undefined;

  /** 選べる枠のうち選んだもの（前の提出で選んだが今は選べない枠は数えない） */
  const chosen = view.allSlots.filter((s) => selected.has(s.startAt) && available.has(s.startAt));
  const totalRequests = view.subjects.reduce((n, s) => n + (requests[s.id] ?? 1), 0);
  const left = timeLeft(view.deadline);

  async function submit() {
    if (!isOff && totalRequests > 0 && chosen.length === 0 && view!.availableSlots.length > 0) {
      if (!confirm("行ける時間がまだ選ばれていません。このまま提出しますか？\n\n（行ける時間が無いと、リフレクションは入りません）")) return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await api.student.save({ weekStart: view!.weekStart, isOff, messageToAdmin, slots: [...selected], requests });
      const again = !!view!.submittedAt;
      navigate("/student", { state: { flash: again ? "予定の変更を提出しました" : "予定を提出しました" } });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm font-semibold text-slate-600">{formatWeek(view.weekStart)}</p>

      <Card>
        <p className="text-sm">
          提出期間: {formatDateTime(view.openAt)} 〜 <strong>{formatDateTime(view.deadline)}</strong>
          {editable && left && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">締め切りまで{left}</span>}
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
                {view.subjects.length === 0 && <p className="text-sm text-slate-500">受講している教科がありません。管理者に連絡してください。</p>}
                <div className="space-y-2">
                  {view.subjects.map((s) => (
                    <label key={s.id} className="flex items-center justify-between">
                      <span>{s.name}</span>
                      <select
                        aria-label={`${s.name}の希望回数`}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-base"
                        disabled={!editable}
                        value={requests[s.id] ?? 1}
                        onChange={(e) => setRequests({ ...requests, [s.id]: Number(e.target.value) })}
                      >
                        {Array.from({ length: view.maxWeeklyPerSubject + 1 }, (_, n) => (
                          <option key={n} value={n}>
                            {n === 0 ? "0回（今週は受けない）" : `${n}回`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </Card>

              <Card>
                <h3 className="mb-1 font-bold">行ける時間</h3>
                <p className="mb-2 text-xs text-slate-500">
                  行ける時間をすべてタップしてください（青が選んだ時間）。灰色の時間は選べません。
                  {editable && "曜日・時刻を押すと、その列・行をまとめて選べます（もう一度押すと外れます）。"}
                </p>
                {view.availableSlots.length === 0 ? (
                  <p className="text-sm text-slate-500">今のところ選べる時間がありません。</p>
                ) : (
                  <SlotGrid
                    slots={view.allSlots}
                    onPickGroup={editable ? toggleGroup : undefined}
                    drag={drag}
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
                {view.availableSlots.length > 0 && <ChosenSummary chosen={chosen} totalRequests={totalRequests} />}
                {editable && view.availableSlots.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {view.previousSlots.length > 0 && (
                      <SmallButton variant="secondary" onClick={() => setSelected(new Set(view.previousSlots))}>
                        前の週と同じ時間を選ぶ
                      </SmallButton>
                    )}
                    <SmallButton variant="secondary" onClick={() => setSelected(new Set(view.availableSlots))}>
                      すべて選ぶ
                    </SmallButton>
                    {selected.size > 0 && (
                      <SmallButton variant="secondary" onClick={() => setSelected(new Set())}>
                        すべて外す
                      </SmallButton>
                    )}
                  </div>
                )}
              </Card>
            </>
          )}

          <Card>
            <h3 className="mb-2 font-bold">管理者へのメッセージ（任意）</h3>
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
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-3 bg-gradient-to-t from-slate-50 via-slate-50 to-transparent px-3 pb-1 pt-4 md:bottom-0 md:pb-4">
          {dirty && view.submittedAt && <p className="mb-1 text-center text-xs font-semibold text-amber-700">まだ提出していない変更があります</p>}
          <Button onClick={submit} disabled={busy || (!!view.submittedAt && !dirty)} className="shadow-lg">
            {busy ? "送信中…" : !view.submittedAt ? "提出する" : dirty ? "変更を提出する" : "提出済み（変更はありません）"}
          </Button>
        </div>
      )}
    </div>
  );
}

/** 選んだ時間のまとめ（曜日ごと）と、希望回数とのくらべ */
function ChosenSummary({ chosen, totalRequests }: { chosen: SlotDto[]; totalRequests: number }) {
  const byDay = new Map<string, string[]>();
  for (const s of [...chosen].sort((a, b) => a.startAt.localeCompare(b.startAt))) byDay.set(s.dateKey, [...(byDay.get(s.dateKey) ?? []), s.time]);
  return (
    <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
      <div className="font-semibold">
        選んだ時間: <span className="text-sky-700">{chosen.length}枠</span>
        {totalRequests > 0 && <span className="ml-2 text-xs font-normal text-slate-500">（希望回数は合わせて{totalRequests}回）</span>}
      </div>
      {byDay.size > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
          {[...byDay].map(([day, times]) => {
            const { md, wd } = formatDay(day);
            return (
              <li key={day}>
                {md}（{wd}） {times.join("・")}
              </li>
            );
          })}
        </ul>
      )}
      {totalRequests > 0 && chosen.length > 0 && chosen.length < totalRequests && (
        <p className="mt-1 text-xs text-amber-700">選んだ時間が希望の回数より少ないです。行ける時間を多めに選ぶと、希望の回数が入りやすくなります。</p>
      )}
    </div>
  );
}
