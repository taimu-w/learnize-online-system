/**
 * 自習室の会議室（2026-12-09 ユーザーの指示）。リフレクションのルームとほぼ同じ:
 * ビデオ・音声（P2P、つながらなければ中継）・画面共有（だれでも）・ホワイトボード・チャット。
 * 同時に入れるのは設定の人数まで（3人）、1人1回は設定の分まで（30分）。保存はしない。
 * このファイルは入る前の画面。中の画面は src/web/lesson-room/RoomCall.tsx を使う
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import type { MeetingRoomView } from "../../shared/room-types";
import { ROLE_LABEL } from "../../shared/roles";
import { jstHHMM } from "../../shared/time";
import { usePolling } from "../usePolling";
import { Preview } from "../lesson-room/Preview";
import { RoomCall } from "../lesson-room/RoomCall";
import { BuildingIcon } from "../icons";

export function MeetingRoomPage() {
  const { id = "" } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const [view, setView] = useState<MeetingRoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const [wantMic, setWantMic] = useState(true);
  const [wantCam, setWantCam] = useState(true);

  const load = useCallback(() => {
    api.rooms
      .meeting(id)
      .then((v) => {
        setView(v);
        setError(null);
      })
      .catch((e) => {
        setView(null);
        setError((e as Error).message);
      });
  }, [id]);
  useEffect(load, [load, joined]);
  usePolling(load, 10_000, !joined);
  const onEnd = useCallback((r: string) => {
    setJoined(false);
    setEnded(r);
  }, []);

  if (!me) return null;
  if (joined && view) return <RoomCall channel={`meeting:${id}`} role={me.role} initial={{ mic: wantMic, cam: wantCam }} onEnd={onEnd} />;

  if (ended)
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-slate-900 px-4 text-white">
        <div className="w-full max-w-sm space-y-4 text-center">
          <p className="text-lg font-bold">{ended}</p>
          {view && !view.blockedReason && (
            <button type="button" onClick={() => setEnded(null)} className="block w-full rounded-xl bg-slate-700 px-4 py-3 font-semibold hover:bg-slate-600">
              もう一度入る
            </button>
          )}
          <button type="button" onClick={() => nav("/study")} className="block w-full rounded-xl bg-sky-500 px-4 py-3 font-bold hover:bg-sky-400">
            自習室に戻る
          </button>
        </div>
      </div>
    );

  return (
    <div className="min-h-[100dvh] bg-slate-900 px-4 py-6 text-white">
      <div className="mx-auto max-w-lg space-y-4">
        <Link to="/study" className="text-sm text-slate-300 hover:text-white">
          ← 自習室に戻る
        </Link>
        <h1 className="text-xl font-bold">自習室の会議室</h1>
        {error && <p className="rounded-lg bg-red-500/20 px-3 py-2 text-sm text-red-200">{error}</p>}
        {view && (
          <>
            <div className="rounded-2xl bg-slate-800 p-4">
              <div className="text-2xl font-bold"><BuildingIcon className="mr-1.5 inline align-[-3px]" />{view.name}</div>
              <div className="mt-1 text-sm text-slate-300">
                作った人: {view.createdByName}　{view.maxPeople}人まで・1人{view.minutes}分まで
              </div>
              <div className="mt-3 text-sm">
                {view.people.length === 0 ? (
                  <span className="text-slate-400">まだだれも入っていません</span>
                ) : (
                  <span>
                    入室中（{view.people.length}/{view.maxPeople}人）: {view.people.map((p) => (p.role === "STUDENT" ? p.name : `${ROLE_LABEL[p.role]} ${p.name}`)).join("、")}
                  </span>
                )}
              </div>
              {view.myEndsAt && !view.blockedReason && <p className="mt-2 text-xs text-amber-200">この会議室は {jstHHMM(view.myEndsAt)} まで使えます（最初に入った時刻から{view.minutes}分）</p>}
            </div>
            <Preview mic={wantMic} cam={wantCam} onMic={setWantMic} onCam={setWantCam} />
            {view.blockedReason ? (
              <p className="rounded-lg bg-amber-500/20 px-3 py-3 text-center text-amber-100">{view.blockedReason}</p>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEnded(null);
                  setJoined(true);
                }}
                className="w-full rounded-xl bg-sky-500 px-4 py-4 text-lg font-bold hover:bg-sky-400"
              >
                入室する
              </button>
            )}
            <p className="text-xs text-slate-400">
              ビデオ・音声はつながる相手と直接やりとりします（つながらない回線では中継を使います）。だれでも画面共有ができます。録画はしません。ホワイトボードとチャットは保存されず、だれもいなくなると会議室ごと無くなります。
            </p>
          </>
        )}
      </div>
    </div>
  );
}
