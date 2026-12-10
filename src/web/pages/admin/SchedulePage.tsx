/**
 * 管理者: 週の予定表（日程調整）。自動調整・授業の追加と変更・確定。部品は schedule/（表 Board、切り替え BoardControls、計算 helpers.ts）
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { formatDateTime, formatWeek } from "../../format";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "../../icons";
import { Card, Notice, SmallButton, useFlash } from "../../ui";
import type { BoardLesson, ScheduleBoard } from "../../../shared/schedule-types";
import { addDays, jstHHMM } from "../../../shared/time";
import { isActive, makeLabels, STUDENT_STATE_LABEL, WEEK_STATUS_LABEL } from "./schedule/helpers";

import type { Focus, ViewMode } from "./schedule/types";
import { Empty, SideCard, Stat } from "./schedule/parts";
import { BoardControls } from "./schedule/BoardControls";
import { Board } from "./schedule/Board";

/** 管理者: 自動調整 → 修正 → 確定 */
export function SchedulePage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const week = params.get("week") ?? undefined;
  const flash = useFlash();
  const [b, setB] = useState<ScheduleBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(flash);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState<Focus>(null);
  const [mode, setMode] = useState<ViewMode>("lessons");
  const boardRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    setError(null);
    api.admin
      .schedule(week)
      .then(setB)
      .catch((e) => setError(e.message));
  }, [week]);
  useEffect(load, [load]);

  const L = useMemo(() => (b ? makeLabels(b) : null), [b]);
  if (!b || !L) return error ? <Notice kind="error">{error}</Notice> : <p className="text-slate-500">読み込み中…</p>;

  const confirmed = b.status === "CONFIRMED";
  const activeLessons = b.lessons.filter(isActive);
  const goWeek = (w: string) => {
    setInfo(null);
    setFocus(null);
    setParams({ week: w });
  };

  const run = async () => {
    const msg =
      activeLessons.length > 0
        ? "自動調整をやり直しますか？\n\n「仮」のリフレクションは作り直します（手で直した分も消えます）。手動追加の授業は残ります。"
        : "自動調整をしますか？";
    if (!confirm(msg)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.admin.runSchedule(b.weekStart);
      setInfo(`自動調整しました（${r.created}コマ）。内容を確かめて、必要なら直してから「確定する」を押してください。`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const confirmAll = async () => {
    const notes = [
      warned.length > 0 && `・注意のある授業: ${warned.length}コマ`,
      unmet.length > 0 && `・1回も取れなかった生徒: ${unmet.length}件`,
      shortfall.length > 0 && `・希望回数に届かない生徒: ${shortfall.length}件`,
    ].filter(Boolean);
    const extra = notes.length ? `\n\nまだ残っている点:\n${notes.join("\n")}` : "";
    if (!confirm(`${formatWeek(b.weekStart)}を確定しますか？（${activeLessons.length}コマ）${extra}\n\n確定後は講師・生徒の提出の変更が反映されなくなり、管理者だけが授業を変更できます。`)) return;
    setBusy(true);
    try {
      const r = await api.admin.confirmSchedule(b.weekStart);
      setInfo(`確定しました（${r.confirmed}コマ）。生徒・講師に確定のメールを送ります（「通知の記録」で確認できます）。`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const openNew = (startAt?: string) => {
    const q = new URLSearchParams({ week: b.weekStart });
    if (startAt) q.set("startAt", startAt);
    if (focus?.kind === "student") q.set("student", focus.id);
    navigate(`/admin/schedule/new?${q}`);
  };
  const openEdit = (l: BoardLesson) => navigate(`/admin/schedule/lessons/${l.id}?week=${b.weekStart}`);

  /** まだ自動調整も手での追加もしていない週は、「取れなかった」を数えない（まだ組んでいないだけなので） */
  const notYet = b.status === "OPEN" && activeLessons.length === 0;
  const unmet = notYet ? [] : b.unmet;
  const shortfall = notYet ? [] : b.shortfall.filter((s) => s.assigned > 0);
  const warned = activeLessons.filter((l) => l.warnings.length > 0).sort((x, y) => x.startAt.localeCompare(y.startAt));
  /** 右の列から生徒を選んだら、表まで動かす */
  const focusStudent = (id: string) => {
    setFocus({ kind: "student", id });
    boardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const excluded = b.students.filter((s) => s.state !== "SUBMITTED");
  const notSubmitted = excluded.filter((s) => s.state === "NOT_SUBMITTED");
  const unusedTeachers = b.teachers.filter((t) => !t.submitted || t.offByAdmin);
  const messages = [
    ...b.teachers.filter((t) => t.messageToAdmin).map((t) => ({ who: `講師 ${L.full(t.id)}`, body: t.messageToAdmin })),
    ...b.students.filter((s) => s.messageToAdmin).map((s) => ({ who: `生徒 ${L.full(s.id)}`, body: s.messageToAdmin })),
  ];

  return (
    <div className="space-y-4">
      {/* 週の切り替えと、主な操作 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg bg-white shadow-sm ring-1 ring-slate-200">
          <button type="button" className="rounded-l-lg p-2 text-lg hover:bg-slate-50" aria-label="前の週" onClick={() => goWeek(addDays(b.weekStart, -7))}>
            <ChevronLeftIcon />
          </button>
          <span className="px-2 text-sm font-semibold">{formatWeek(b.weekStart)}</span>
          <button type="button" className="rounded-r-lg p-2 text-lg hover:bg-slate-50" aria-label="次の週" onClick={() => goWeek(addDays(b.weekStart, 7))}>
            <ChevronRightIcon />
          </button>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            confirmed ? "bg-emerald-100 text-emerald-800" : b.status === "AUTO_SCHEDULED" ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-700"
          }`}
        >
          {WEEK_STATUS_LABEL[b.status]}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <SmallButton variant="secondary" onClick={() => openNew()} className="flex items-center gap-1">
            <PlusIcon /> リフレクションを追加
          </SmallButton>
          <SmallButton variant="secondary" disabled={busy || confirmed} onClick={run}>
            {busy ? "計算中…" : activeLessons.length > 0 ? "自動調整をやり直す" : "自動調整する"}
          </SmallButton>
          <SmallButton disabled={busy || confirmed || activeLessons.length === 0} onClick={confirmAll}>
            確定する
          </SmallButton>
        </div>
      </div>
      <Notice kind="error">{error}</Notice>
      <Notice kind="success">{info}</Notice>

      {/* ひと目でわかる数字 */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        <Stat label="授業" value={`${activeLessons.length}コマ`} sub={`仮 ${activeLessons.filter((l) => l.status === "TENTATIVE").length}・確定 ${activeLessons.filter((l) => l.status === "CONFIRMED").length}`} />
        <Stat label="1回も取れなかった" value={notYet ? "—" : `${unmet.length}件`} sub={notYet ? "自動調整のあとに出ます" : undefined} tone={unmet.length ? "red" : undefined} />
        <Stat label="希望回数に届かない" value={notYet ? "—" : `${shortfall.length}件`} tone={shortfall.length ? "amber" : undefined} />
        <Stat label="注意のある授業" value={`${warned.length}コマ`} tone={warned.length ? "amber" : undefined} />
        <Stat label="未提出の生徒" value={`${notSubmitted.length}人`} tone={notSubmitted.length ? "amber" : undefined} />
        <Stat label="シフトを使わない講師" value={`${unusedTeachers.length}人`} />
        <Stat label="管理者へのメッセージ" value={`${messages.length}件`} tone={messages.length ? "sky" : undefined} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <div ref={boardRef} className="scroll-mt-4">
        <Card>
          <BoardControls b={b} L={L} focus={focus} setFocus={setFocus} mode={mode} setMode={setMode} />
          <Board b={b} L={L} focus={focus} mode={mode} onNew={openNew} onEdit={openEdit} />
        </Card>
        </div>

        <div className="grid content-start gap-4 md:grid-cols-3 2xl:grid-cols-1">
          <SideCard title="要確認">
            {notYet ? (
              <p className="text-sm text-slate-400">「自動調整する」を押すと、回数が足りない生徒をここに出します</p>
            ) : unmet.length === 0 && shortfall.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-1 text-sm">
                {unmet.map((u) => (
                  <li key={u.studentId + u.subjectId}>
                    <button type="button" className="text-left hover:underline" onClick={() => focusStudent(u.studentId)}>
                      <span className="mr-1 rounded bg-red-100 px-1 text-xs font-semibold text-red-700">0回</span>
                      {L.full(u.studentId)}（{L.full(u.subjectId)}）
                    </button>
                  </li>
                ))}
                {shortfall.map((s) => (
                  <li key={s.studentId + s.subjectId}>
                    <button type="button" className="text-left hover:underline" onClick={() => focusStudent(s.studentId)}>
                      <span className="mr-1 rounded bg-amber-100 px-1 text-xs font-semibold text-amber-800">
                        {s.assigned}/{s.requested}
                      </span>
                      {L.full(s.studentId)}（{L.full(s.subjectId)}）
                    </button>
                  </li>
                ))}
                <li className="pt-1 text-xs text-slate-500">名前を押すと、その生徒の空き時間を表に出します</li>
              </ul>
            )}
          </SideCard>
          {warned.length > 0 && (
            <SideCard title="注意のある授業">
              <ul className="space-y-1 text-sm">
                {warned.map((l) => (
                  <li key={l.id}>
                    <button type="button" className="text-left hover:underline" onClick={() => openEdit(l)}>
                      <span className="text-xs text-slate-500">
                        {formatDateTime(l.startAt)}〜{jstHHMM(l.endAt)}
                      </span>{" "}
                      {L.full(l.studentId)}（{L.full(l.subjectId)}）
                      <span className="block text-xs text-amber-700">{l.warnings.join("、")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </SideCard>
          )}
          <SideCard title="自動調整の対象外">
            {excluded.length === 0 && unusedTeachers.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-1 text-sm">
                {excluded.map((s) => (
                  <li key={s.id}>
                    生徒 {L.full(s.id)} — <span className={s.state === "NOT_SUBMITTED" ? "text-amber-700" : "text-slate-500"}>{STUDENT_STATE_LABEL[s.state]}</span>
                  </li>
                ))}
                {unusedTeachers.map((t) => (
                  <li key={t.id}>
                    講師 {L.full(t.id)} — <span className="text-slate-500">{t.offByAdmin ? "今週休み（管理者）" : "未提出"}</span>
                  </li>
                ))}
              </ul>
            )}
          </SideCard>
          <SideCard title="管理者へのメッセージ">
            {messages.length === 0 ? (
              <Empty />
            ) : (
              <ul className="space-y-2 text-sm">
                {messages.map((m, i) => (
                  <li key={i} className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <div className="text-xs text-slate-500">{m.who}</div>
                    <div className="whitespace-pre-wrap">{m.body}</div>
                  </li>
                ))}
              </ul>
            )}
          </SideCard>
        </div>
      </div>
    </div>
  );
}
