/**
 * 自習室の会議室の扉の前に立ったときに出す、右のパネル（2026-12-10、ユーザーの指示: 下のボタンではなく、地図の上の会議室へ行って入る）。
 * 空いている会議室なら名前を決めて使い始め、使われている会議室なら入る。
 * 会議室では、ビデオ・音声・画面共有・ホワイトボード・チャットが使える（人数と1人の時間は管理画面の設定）。
 * 入ると自習室からは出る（/meeting/:id へ移る）
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import type { MeetingSummary } from "../../shared/room-types";
import { ROLE_LABEL } from "../../shared/roles";
import { meetingRoomLabel } from "../../shared/study-map";
import { BuildingIcon } from "../icons";

export function MeetingDoorPanel({
  slot,
  meeting,
  minutes,
  maxPeople,
  onClose,
  onChanged,
}: {
  slot: number;
  /** この会議室を今使っていれば、その会議室 */
  meeting: MeetingSummary | undefined;
  minutes: number;
  maxPeople: number;
  onClose: () => void;
  /** 一覧を読み直す（ほかの人が先に使い始めたときなど） */
  onChanged: () => void;
}) {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const label = meetingRoomLabel(slot);

  const create = async () => {
    setBusy(true);
    setErr(null);
    try {
      const m = await api.rooms.createMeeting(name.trim(), slot);
      nav(`/meeting/${m.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      onChanged();
    }
  };

  return (
    <aside className="absolute inset-y-0 right-0 z-10 w-80 max-w-[90%] overflow-y-auto bg-white p-3 text-slate-900 shadow-2xl">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-base font-bold">
          <BuildingIcon />
          {label}
        </span>
        <button type="button" className="text-sm text-slate-500" onClick={onClose}>
          閉じる
        </button>
      </div>
      <p className="text-xs text-slate-600">
        ビデオ・音声・画面共有・ホワイトボード・チャットが使える部屋です。{maxPeople}人まで、1人1回{minutes}分まで。入ると自習室からは出ます。だれもいなくなると、しばらくして空きに戻ります（ホワイトボードとチャットは保存されません）。
      </p>

      {meeting ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div className="text-xs font-semibold text-amber-700">使用中</div>
          <div className="mt-0.5 truncate text-sm font-bold">{meeting.name}</div>
          <div className="mt-1 text-xs text-slate-600">
            {meeting.people.length === 0
              ? "まだだれもいません"
              : `入っている人（${meeting.people.length}/${meeting.maxPeople}人）: ${meeting.people.map((p) => (p.role === "STUDENT" ? p.name : `${p.name}（${ROLE_LABEL[p.role]}）`)).join("、")}`}
          </div>
          <button
            type="button"
            disabled={meeting.full}
            onClick={() => nav(`/meeting/${meeting.id}`)}
            className="mt-2 w-full rounded-lg bg-sky-600 px-2 py-2 text-sm font-bold text-white hover:bg-sky-700 disabled:bg-slate-300"
          >
            {meeting.full ? "満員です" : `${label}に入る`}
          </button>
        </div>
      ) : (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
          <div className="text-xs font-semibold text-emerald-700">空いています</div>
          <label className="mt-1 block text-xs text-slate-600">
            会議室の名前（なくてもよい。空なら「あなたの名前の会議室」）
            <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="例: 英語の音読の練習" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" />
          </label>
          <button type="button" disabled={busy} onClick={() => void create()} className="mt-2 w-full rounded-lg bg-emerald-600 px-2 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
            {busy ? "準備しています…" : `${label}を使う（入る）`}
          </button>
        </div>
      )}
      {err && <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-700">{err}</p>}
    </aside>
  );
}
