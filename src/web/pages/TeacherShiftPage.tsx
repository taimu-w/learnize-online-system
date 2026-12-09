/**
 * 講師のシフトの提出の画面（入れる枠と、枠ごとの生徒の指定）
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { formatDateTime, formatWeek } from "../format";
import { cellClass, SlotGrid } from "../SlotGrid";
import { Button, Card, Notice, SmallButton } from "../ui";
import type {
  StudentFilterKind,
  TeacherMessageInput,
  TeacherSlotInput,
  TeacherSubmissionView,
} from "../../shared/submission-types";

/** TAP＝タップするごとに 可能 → 希望 → 取り消し と切り替える。FILTER＝生徒指定の欄を開く */
type Mode = "TAP" | "FILTER";
const MODES: { mode: Mode; label: string }[] = [
  { mode: "TAP", label: "可能・希望を入れる" },
  { mode: "FILTER", label: "生徒指定" },
];
const FILTER_LABEL: Record<StudentFilterKind, string> = { ALL: "全員OK", ONLY: "この生徒のみ", EXCEPT: "この生徒以外" };

/** 講師のシフト提出（スマホでも使う） */
export function TeacherShiftPage() {
  const [view, setView] = useState<TeacherSubmissionView | null>(null);
  const [slots, setSlots] = useState<Map<string, TeacherSlotInput>>(new Map());
  const [messages, setMessages] = useState<TeacherMessageInput[]>([]);
  const [messageToAdmin, setMessageToAdmin] = useState("");
  const [mode, setMode] = useState<Mode>("TAP");
  const [filterTarget, setFilterTarget] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const load = useCallback((week?: string) => {
    api.teacher
      .submission(week)
      .then((v) => {
        setView(v);
        setSlots(new Map(v.current.slots.map((s) => [s.startAt, s])));
        setMessages(v.current.messages);
        setMessageToAdmin(v.current.messageToAdmin);
        setFilterTarget(null);
      })
      .catch((e) => setMsg({ text: e.message, err: true }));
  }, []);
  useEffect(() => load(), [load]);

  if (!view) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-slate-500">読み込み中…</p>;
  const editable = view.canEdit;

  function tap(startAt: string) {
    if (!editable) return;
    const next = new Map(slots);
    const cur = next.get(startAt);
    if (mode === "FILTER") {
      if (cur) setFilterTarget(startAt);
      return;
    }
    // 空 → 可能 → 希望 → 取り消し（空）の順に切り替える。生徒指定は可能・希望の間は引き継ぐ
    if (!cur) next.set(startAt, { startAt, preference: "AVAILABLE", studentFilter: "ALL", studentIds: [] });
    else if (cur.preference === "AVAILABLE") next.set(startAt, { ...cur, preference: "PREFERRED" });
    else {
      next.delete(startAt);
      if (filterTarget === startAt) setFilterTarget(null);
    }
    setSlots(next);
  }

  function updateFilter(startAt: string, patch: Partial<TeacherSlotInput>) {
    const cur = slots.get(startAt);
    if (!cur) return;
    setSlots(new Map(slots).set(startAt, { ...cur, ...patch }));
  }

  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      await api.teacher.save({ weekStart: view!.weekStart, slots: [...slots.values()], messages, messageToAdmin });
      const again = !!view!.submittedAt;
      navigate("/teacher", { state: { flash: again ? "シフトの変更を提出しました" : "シフトを提出しました" } });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }

  const target = filterTarget ? slots.get(filterTarget) : undefined;
  const nameOf = (id: string) => view.students.find((s) => s.id === id)?.name ?? "";

  return (
    <div className="space-y-4">
      <div>
        <select
          aria-label="提出する週"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
          value={view.weekStart}
          onChange={(e) => load(e.target.value)}
        >
          {view.weekOptions.map((w) => (
            <option key={w} value={w}>
              {formatWeek(w)}
            </option>
          ))}
        </select>
      </div>

      <Card>
        <p className="text-sm">
          締め切り: <strong>{formatDateTime(view.deadline)}</strong>
        </p>
        <p className="mt-1 text-sm">
          {view.submittedAt ? (
            <span className="text-emerald-700">提出済み（{formatDateTime(view.submittedAt)}）</span>
          ) : (
            <span className="text-amber-700">まだ提出していません</span>
          )}
        </p>
        <p className="mt-2 text-xs text-slate-500">
          締め切りまでは何度でも直せます。締め切りを過ぎると、提出したシフトは変更できません（まだ提出していなければ、締め切り後も提出できます）。
        </p>
        {view.lockedReason && (
          <div className="mt-3">
            <Notice kind="error">{view.lockedReason}</Notice>
          </div>
        )}
      </Card>

      {!view.isOffByAdmin && (
        <Card>
          {editable && (
            <>
              <div className="mb-2 grid grid-cols-2 gap-1">
                {MODES.map((m) => (
                  <SmallButton key={m.mode} variant={mode === m.mode ? "primary" : "secondary"} onClick={() => { setMode(m.mode); setFilterTarget(null); }}>
                    {m.label}
                  </SmallButton>
                ))}
              </div>
              <p className="mb-2 text-xs text-slate-500">
                {mode === "FILTER"
                  ? "生徒を指定したい枠（可能・希望のマス）をタップしてください。"
                  : "マスをタップするごとに「可能」→「希望」→ 取り消し と切り替わります。「希望」は生徒には見えません。"}
              </p>
            </>
          )}
          <SlotGrid
            slots={view.slots}
            renderCell={(s) => {
              const cur = slots.get(s.startAt);
              const kind = !cur ? "empty" : cur.preference === "PREFERRED" ? "strong" : "on";
              const ring = filterTarget === s.startAt ? "ring-2 ring-offset-1 ring-amber-500" : "";
              return (
                <button type="button" aria-label={`${s.dateKey} ${s.time}`} className={cellClass(kind, ring)} onClick={() => tap(s.startAt)} disabled={!editable}>
                  {cur ? (cur.preference === "PREFERRED" ? "希" : "可") : "−"}
                  {cur && cur.studentFilter !== "ALL" && <span className="ml-0.5 text-[10px]">●</span>}
                </button>
              );
            }}
          />
          <p className="mt-2 text-xs text-slate-500">可＝可能、希＝希望、●＝生徒指定あり</p>

          {target && (
            <div className="mt-3 space-y-2 rounded-lg bg-amber-50 p-3 text-sm">
              <div className="font-semibold">生徒指定（{formatDateTime(target.startAt)}）</div>
              <div className="flex flex-wrap gap-3">
                {(Object.keys(FILTER_LABEL) as StudentFilterKind[]).map((f) => (
                  <label key={f} className="flex items-center gap-1">
                    <input type="radio" checked={target.studentFilter === f} onChange={() => updateFilter(target.startAt, { studentFilter: f })} />
                    {FILTER_LABEL[f]}
                  </label>
                ))}
              </div>
              {target.studentFilter !== "ALL" && (
                <div className="flex flex-wrap gap-3">
                  {view.students.map((st) => (
                    <label key={st.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={target.studentIds.includes(st.id)}
                        onChange={(e) =>
                          updateFilter(target.startAt, {
                            studentIds: e.target.checked ? [...target.studentIds, st.id] : target.studentIds.filter((x) => x !== st.id),
                          })
                        }
                      />
                      {st.name}
                    </label>
                  ))}
                </div>
              )}
              <SmallButton variant="secondary" onClick={() => setFilterTarget(null)}>
                閉じる
              </SmallButton>
            </div>
          )}

          {editable && (
            <div className="mt-3 flex flex-wrap gap-2">
              {view.previousSlots.length > 0 && (
                <SmallButton variant="secondary" onClick={() => setSlots(new Map(view.previousSlots.map((s) => [s.startAt, s])))}>
                  前の週と同じにする
                </SmallButton>
              )}
              <SmallButton variant="secondary" onClick={() => setSlots(new Map())}>
                すべて消す
              </SmallButton>
            </div>
          )}

          {[...slots.values()].some((s) => s.studentFilter !== "ALL") && (
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              {[...slots.values()]
                .filter((s) => s.studentFilter !== "ALL")
                .sort((a, b) => a.startAt.localeCompare(b.startAt))
                .map((s) => (
                  <li key={s.startAt}>
                    {formatDateTime(s.startAt)}: {FILTER_LABEL[s.studentFilter]}（{s.studentIds.map(nameOf).join("、") || "未選択"}）
                  </li>
                ))}
            </ul>
          )}
        </Card>
      )}

      {!view.isOffByAdmin && (
        <Card>
          <h3 className="mb-2 font-bold">生徒へのメッセージ</h3>
          <p className="mb-2 text-xs text-slate-500">例: 土曜日にしてくれるとうれしいです。生徒を選ばなければ、担当の生徒全員に表示されます。</p>
          <div className="space-y-3">
            {messages.map((m, i) => (
              <div key={i} className="space-y-1 rounded-lg bg-slate-50 p-2">
                <textarea
                  className="w-full rounded-md border border-slate-300 p-2 text-sm"
                  rows={2}
                  value={m.body}
                  disabled={!editable}
                  onChange={(e) => setMessages(messages.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))}
                />
                <div className="flex flex-wrap gap-3 text-xs">
                  {view.students.map((st) => (
                    <label key={st.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        disabled={!editable}
                        checked={m.studentIds.includes(st.id)}
                        onChange={(e) =>
                          setMessages(
                            messages.map((x, j) =>
                              j === i
                                ? { ...x, studentIds: e.target.checked ? [...x.studentIds, st.id] : x.studentIds.filter((y) => y !== st.id) }
                                : x,
                            ),
                          )
                        }
                      />
                      {st.name}
                    </label>
                  ))}
                  {editable && (
                    <button className="ml-auto text-red-600 underline" onClick={() => setMessages(messages.filter((_, j) => j !== i))}>
                      削除
                    </button>
                  )}
                </div>
              </div>
            ))}
            {editable && (
              <SmallButton variant="secondary" onClick={() => setMessages([...messages, { body: "", studentIds: [] }])}>
                ＋ メッセージを追加
              </SmallButton>
            )}
          </div>

          <h3 className="mb-2 mt-5 font-bold">管理者へのメッセージ</h3>
          <textarea
            className="w-full rounded-md border border-slate-300 p-2 text-sm"
            rows={2}
            value={messageToAdmin}
            disabled={!editable}
            onChange={(e) => setMessageToAdmin(e.target.value)}
          />
        </Card>
      )}

      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      {editable && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-3 bg-gradient-to-t from-slate-50 via-slate-50 to-transparent px-3 pb-1 pt-4 md:bottom-0 md:pb-4">
          <Button onClick={submit} disabled={busy} className="shadow-lg">
            {busy ? "送信中…" : view.submittedAt ? "変更を提出する" : "提出する"}
          </Button>
        </div>
      )}
    </div>
  );
}
