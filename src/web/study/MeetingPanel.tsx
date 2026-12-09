/**
 * 自習室の右のパネル: 会議室の一覧と、会議室を作る。
 * 会議室は自習室の中の部屋で、ビデオ・音声・画面共有・ホワイトボード・チャットが使える（人数と1人の時間は管理画面の設定）。
 * 入ると自習室からは出る（/meeting/:id へ移る）
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { usePolling } from "../usePolling";
import type { MeetingSummary } from "../../shared/room-types";
import { ROLE_LABEL } from "../../shared/roles";
import { BuildingIcon } from "../icons";

/** 一覧を読み直す間隔 */
const MEETINGS_POLL_MS = 5_000;

export function MeetingPanel({ minutes, maxPeople, onClose }: { minutes: number; maxPeople: number; onClose: () => void }) {
  const nav = useNavigate();
  const [list, setList] = useState<MeetingSummary[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.rooms
      .meetings()
      .then((r) => setList(r.meetings))
      .catch((e) => setErr((e as Error).message));
  }, []);
  useEffect(load, [load]);
  usePolling(load, MEETINGS_POLL_MS, true);

  const enter = (m: MeetingSummary) => {
    if (!confirm(`「${m.name}」に入りますか？（自習室からは出ます）`)) return;
    nav(`/meeting/${m.id}`);
  };
  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      const m = await api.rooms.createMeeting(name.trim());
      nav(`/meeting/${m.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <aside className="absolute inset-y-0 right-0 z-10 w-80 max-w-[90%] overflow-y-auto bg-white p-3 text-slate-900 shadow-2xl">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-bold">会議室</span>
        <button type="button" className="text-sm text-slate-500" onClick={onClose}>
          閉じる
        </button>
      </div>
      <p className="text-xs text-slate-600">
        ビデオ・音声・画面共有・ホワイトボード・チャットが使える部屋です。{maxPeople}人まで、1人1回{minutes}分まで。だれもいなくなると、しばらくして無くなります（ホワイトボードとチャットは保存されません）。
      </p>

      <div className="mt-3 space-y-2">
        {list === null ? (
          <p className="text-sm text-slate-500">読み込み中…</p>
        ) : list.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-2 py-2 text-sm text-slate-500">今は会議室がありません</p>
        ) : (
          list.map((m) => (
            <div key={m.id} className="rounded-lg border border-slate-200 p-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold"><BuildingIcon className="mr-1 inline align-[-2px]" />{m.name}</span>
                <span className={`shrink-0 text-xs ${m.full ? "text-red-600" : "text-slate-500"}`}>
                  {m.people.length}/{m.maxPeople}人
                </span>
              </div>
              <div className="mt-0.5 truncate text-xs text-slate-500">
                {m.people.length === 0 ? "まだだれもいません" : m.people.map((p) => (p.role === "STUDENT" ? p.name : `${p.name}（${ROLE_LABEL[p.role]}）`)).join("、")}
              </div>
              <button
                type="button"
                disabled={m.full}
                onClick={() => enter(m)}
                className="mt-1.5 w-full rounded-lg bg-sky-600 px-2 py-1.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:bg-slate-300"
              >
                {m.full ? "満員です" : "入る"}
              </button>
            </div>
          ))
        )}
      </div>

      <div className="mt-4 border-t border-slate-200 pt-3">
        <label className="block text-xs text-slate-600">
          会議室の名前（空なら「あなたの名前の会議室」）
          <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="例: 英語の音読の練習" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
        </label>
        <button type="button" disabled={busy} onClick={() => void create()} className="mt-2 w-full rounded-lg bg-emerald-600 px-2 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
          {busy ? "作っています…" : "＋ 会議室を作って入る"}
        </button>
        {err && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{err}</p>}
      </div>
    </aside>
  );
}
