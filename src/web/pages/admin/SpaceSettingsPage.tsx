/**
 * 管理者: ルーム・自習室の設定
 */
import { useEffect, useState } from "react";
import { api } from "../../api";
import { Card, Notice, SmallButton, TextInput } from "../../ui";
import { WEEKDAY_LABELS } from "../../../shared/time";
import type { SpaceSettingsDto } from "../../../shared/room-types";

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** 管理者: 専用ルーム（入れる時間・閉じる時間）と自習室（曜日ごとの開く時間・同時に話せる人数）の設定 */
export function SpaceSettingsPage() {
  const [s, setS] = useState<SpaceSettingsDto | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.rooms.spaceSettings().then(setS).catch((e) => setMsg({ text: (e as Error).message, err: true }));
  }, []);
  if (!s) return msg ? <Notice kind="error">{msg.text}</Notice> : null;

  const hourOf = (wd: number) => s.studyRoomHours.find((h) => h.weekday === wd);
  const setHour = (wd: number, patch: { open?: string; close?: string } | null) => {
    const others = s.studyRoomHours.filter((h) => h.weekday !== wd);
    if (patch === null) return setS({ ...s, studyRoomHours: others });
    const cur = hourOf(wd) ?? { weekday: wd, open: "15:00", close: "22:00" };
    setS({ ...s, studyRoomHours: [...others, { ...cur, ...patch }].sort((a, b) => a.weekday - b.weekday) });
  };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      setS(await api.rooms.saveSpaceSettings(s));
      setMsg({ text: "保存しました", err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };

  const num = (v: string) => (v === "" ? 0 : Number(v));

  return (
    <div className="max-w-2xl space-y-4">
      <Card>
        <h2 className="mb-3 text-base font-bold">リフレクションのルーム</h2>
        <div className="space-y-3 text-sm">
          <label className="flex flex-wrap items-center gap-2">
            開始の
            <TextInput type="number" min={0} max={60} className="w-20" value={s.roomOpenMinutesBefore} onChange={(e) => setS({ ...s, roomOpenMinutesBefore: num(e.target.value) })} />
            分前から入れる
          </label>
          <label className="flex flex-wrap items-center gap-2">
            予定の終了時刻を過ぎ、生徒と講師の両方が退室してから
            <TextInput type="number" min={0} max={120} className="w-20" value={s.roomCloseMinutesAfterLeave} onChange={(e) => setS({ ...s, roomCloseMinutesAfterLeave: num(e.target.value) })} />
            分で閉じる
          </label>
          <p className="text-xs text-slate-500">仕様の初期値: 5分前から入れる、両方が退室した20分後に閉じる。閉じるとホワイトボードとルームのチャットは消えます。</p>
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-bold">自習室（アバター空間）</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500">
            <tr>
              <th className="py-1">曜日</th>
              <th className="py-1">開く</th>
              <th className="py-1">開ける時刻</th>
              <th className="py-1">閉める時刻</th>
            </tr>
          </thead>
          <tbody>
            {WEEKDAY_ORDER.map((wd) => {
              const h = hourOf(wd);
              return (
                <tr key={wd} className="border-t border-slate-100">
                  <td className="py-1.5 font-semibold">{WEEKDAY_LABELS[wd]}</td>
                  <td className="py-1.5">
                    <input type="checkbox" checked={!!h} onChange={(e) => setHour(wd, e.target.checked ? {} : null)} aria-label={`${WEEKDAY_LABELS[wd]}曜日に開く`} />
                  </td>
                  <td className="py-1.5">
                    <TextInput type="time" step={300} disabled={!h} value={h?.open ?? ""} onChange={(e) => setHour(wd, { open: e.target.value })} />
                  </td>
                  <td className="py-1.5">
                    <TextInput type="time" step={300} disabled={!h} value={h?.close ?? ""} onChange={(e) => setHour(wd, { close: e.target.value })} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="mt-2 flex flex-wrap gap-2">
          <SmallButton variant="secondary" onClick={() => setS({ ...s, studyRoomHours: WEEKDAY_ORDER.map((weekday) => ({ weekday, open: "15:00", close: "22:00" })) })}>
            毎日 15:00〜22:00 にする
          </SmallButton>
        </div>
        <label className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          同時に話せるのは
          <TextInput type="number" min={2} max={6} className="w-20" value={s.studyRoomMaxTalkers} onChange={(e) => setS({ ...s, studyRoomMaxTalkers: num(e.target.value) })} />
          人まで
        </label>
        <p className="mt-2 text-xs text-slate-500">
          仕様の初期値: 毎日 15:00〜22:00、同時に話せるのは3人まで（通話は P2P なので、人数を増やすと端末と回線の負担が増えます）。閉める時刻になると、自習室にいる人は自動で出されます（管理者を除く）。
        </p>
      </Card>

      <Card>
        <h2 className="font-bold">自習室の会議室</h2>
        <p className="mt-1 text-xs text-slate-500">自習室の中で作る会議室（ビデオ・音声・画面共有・ホワイトボード・チャット）。自習室が開いている間だけ作れます。</p>
        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          1人が1回に使えるのは
          <TextInput type="number" min={5} max={180} className="w-20" value={s.meetingRoomMinutes} onChange={(e) => setS({ ...s, meetingRoomMinutes: num(e.target.value) })} />
          分まで
        </label>
        <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          同時に入れるのは
          <TextInput type="number" min={2} max={6} className="w-20" value={s.meetingRoomMaxPeople} onChange={(e) => setS({ ...s, meetingRoomMaxPeople: num(e.target.value) })} />
          人まで
        </label>
        <p className="mt-2 text-xs text-slate-500">初期値: 1人1回30分まで、3人まで。時間になると、その人は会議室から自動で出されます。</p>
      </Card>

      {msg && <Notice kind={msg.err ? "error" : "success"}>{msg.text}</Notice>}
      <SmallButton onClick={save} disabled={busy}>
        {busy ? "保存しています…" : "保存する"}
      </SmallButton>
    </div>
  );
}
