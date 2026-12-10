/**
 * 自習室（アバター空間）。アバターを動かして移動し、近づいた人と話せる（音声は P2P、同時に話せるのは設定の人数まで）。
 * 開いている時間は管理者が曜日ごとに設定。「ルームの入口」に、今日の自分のリフレクションのルームの扉が出る。
 * このファイルは入る前の画面（開いている時間・アバターの見た目・マイク）。中の画面は src/web/study/
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { homePath, useAuth } from "../auth";
import { preferredDevice, setPreferredDevice } from "../rtc/mesh";
import { DevicePicker } from "../room/media-ui";
import type { StudySpaceView } from "../../shared/room-types";
import { AvatarEditor } from "../room/AvatarParts";
import type { Role } from "../../shared/roles";
import { jstHHMM, toJst, WEEKDAY_LABELS } from "../../shared/time";
import { usePolling } from "../usePolling";
import { StudySpace } from "../study/StudySpace";
import { ChevronRightIcon, VideoIcon } from "../icons";

const homeOf = (role: Role) => homePath(role, "/admin/rooms");

/** 自習室の入口（入ったら StudySpace に切り替える） */
export function StudySpacePage() {
  const { me } = useAuth();
  const [v, setV] = useState<StudySpaceView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const [mic, setMic] = useState(true);
  const load = useCallback(() => {
    api.rooms
      .study()
      .then((x) => {
        setV(x);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(load, [load, inside]);
  usePolling(load, 20_000, !inside);
  if (!me) return null;
  if (inside && v)
    return (
      <StudySpace
        view={v}
        initialMic={mic}
        onEnd={(r) => {
          setInside(false);
          setEnded(r);
          load();
        }}
      />
    );

  const canEnter = v && (v.open || me.isAdmin);
  // スマホは1列。PC・タブレット（lg 以上）は左に開いている時間・入るボタン、右にアバターの設定（2026-12-10、ユーザーの指示）
  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-sky-50 to-white px-4 py-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-lg space-y-4 lg:max-w-5xl">
        <Link to={homeOf(me.role)} className="text-sm text-slate-500 hover:text-slate-800">
          ← 戻る
        </Link>
        <h1 className="text-xl font-bold lg:text-2xl">自習室</h1>
        {ended && <p className="rounded-lg bg-sky-100 px-3 py-2 text-sm text-sky-900">{ended}</p>}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {v && (
          <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
            <div className="space-y-4">
              <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 lg:p-5">
                {v.open ? (
                  <p className="text-lg font-bold text-emerald-700">開いています{v.closesAt ? `（${jstHHMM(v.closesAt)} まで）` : ""}</p>
                ) : (
                  <p className="text-lg font-bold text-slate-500">
                    今は閉まっています{v.nextOpensAt ? `（次は ${toJst(new Date(v.nextOpensAt)).month}/${toJst(new Date(v.nextOpensAt)).day}（${WEEKDAY_LABELS[toJst(new Date(v.nextOpensAt)).weekday]}）${jstHHMM(v.nextOpensAt)} から）` : ""}
                  </p>
                )}
                <p className="mt-1 text-sm text-slate-600">今いる人: {v.people}人</p>
                <p className="mt-2 text-xs text-slate-500">
                  アバターを動かして、近くの人と話せます（同時に話せるのは{v.maxTalkers}人まで）。「もくもくエリア」「図書室」では話しません。話したくないときは「話さない」にできます。ビデオ・画面共有・ホワイトボードを使うときは「会議室フロア」の会議室へ行って入ります。
                </p>
                <ul className="mt-2 space-y-0.5 text-xs text-slate-500">
                  <li>・ダブルクリック（ダブルタップ）した場所へ歩く。いすなら座る</li>
                  <li>・クリック（タップ）した場所を見る。スクロール・ドラッグで見る場所を動かす</li>
                  <li>・PC は矢印キー・WASD でも歩ける</li>
                </ul>
                <details className="mt-2 text-xs text-slate-500" open={window.innerWidth >= 1024}>
                  <summary className="cursor-pointer">開いている時間</summary>
                  <ul className="mt-1 grid grid-cols-2 gap-x-4 sm:grid-cols-4 lg:grid-cols-2">
                    {[1, 2, 3, 4, 5, 6, 0].map((wd) => {
                      const h = v.hours.find((x) => x.weekday === wd);
                      return (
                        <li key={wd}>
                          {WEEKDAY_LABELS[wd]}: {h ? `${h.open}〜${h.close}` : "休み"}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              </div>
              {canEnter ? (
                <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 lg:p-5">
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={mic} onChange={(e) => setMic(e.target.checked)} />
                    マイクをオンにして入る
                  </label>
                  {mic && <MicChoice />}
                  <button
                    type="button"
                    onClick={() => {
                      setEnded(null);
                      setInside(true);
                    }}
                    className="w-full rounded-xl bg-sky-600 px-4 py-4 text-lg font-bold text-white hover:bg-sky-700"
                  >
                    自習室に入る
                  </button>
                  {!v.open && me.isAdmin && <p className="text-xs text-slate-500">管理者は開いていない時間も入れます（準備・確認用）。</p>}
                </div>
              ) : null}
              <Link to="/device-check" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50">
                <VideoIcon className="text-xl text-sky-600" />
                <span className="flex-1">
                  <span className="block text-sm font-semibold">音声・ビデオのテスト</span>
                  <span className="block text-xs text-slate-500">マイク・スピーカー・カメラが使えるか、入る前に確かめられます</span>
                </span>
                <ChevronRightIcon className="text-slate-400" />
              </Link>
            </div>
            <AvatarEditor initial={v.avatar} onSaved={(a) => setV({ ...v, avatar: a })} />
          </div>
        )}
      </div>
    </div>
  );
}

/** 入る前に選ぶマイク */
function MicChoice() {
  const [id, setId] = useState(() => preferredDevice("audioinput") ?? "");
  return (
    <DevicePicker
      kind="audioinput"
      value={id}
      refreshKey={null}
      light
      onChange={(v) => {
        setPreferredDevice("audioinput", v || null);
        setId(v);
      }}
    />
  );
}
