/**
 * リフレクションの専用ルーム（担当の講師と生徒。管理者も入れる）。
 * ビデオ・音声（P2P）、ホワイトボード（LaTeX 可）、ルームのチャット、画面共有（講師だけ）。
 * 録画・スナップショットはしない。ホワイトボードとチャットは保存しない（ルームが閉じると消える）。
 * このファイルは入る前の画面。中の画面と接続は src/web/lesson-room/
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { formatDateTime } from "../format";
import type { LessonRoomView } from "../../shared/room-types";
import { ROLE_LABEL } from "../../shared/roles";
import { jstHHMM } from "../../shared/time";
import { usePolling } from "../usePolling";
import { Preview } from "../lesson-room/Preview";
import { EndedScreen, roomBackPath } from "../lesson-room/EndedScreen";
import { RoomCall } from "../lesson-room/RoomCall";

/** ルームの入口（入る前の確認）。入ったら RoomCall、出たら EndedScreen に切り替える */
export function LessonRoomPage() {
  const { lessonId = "" } = useParams();
  const { me } = useAuth();
  const [view, setView] = useState<LessonRoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [ended, setEnded] = useState<string | null>(null);
  const [wantMic, setWantMic] = useState(true);
  const [wantCam, setWantCam] = useState(me?.role !== "ADMIN");
  // 見守りの管理者（自分の授業でない管理者の講師も）は、最初はカメラを切る
  const watching = view?.myRole === "ADMIN";
  useEffect(() => {
    if (watching) setWantCam(false);
  }, [watching]);

  const load = useCallback(() => {
    api.rooms
      .lesson(lessonId)
      .then((v) => {
        setView(v);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, [lessonId]);
  useEffect(load, [load, joined]);
  usePolling(load, 15_000, !joined);

  if (!me) return null;
  /** このルームでの立場（自分の授業でない管理者は ADMIN） */
  const role = view?.myRole ?? me.role;
  if (ended)
    return (
      <EndedScreen role={role} reason={ended} lessonId={lessonId} onRejoin={() => {
        setEnded(null);
        load();
      }} />
    );
  if (joined && view) return <RoomCall channel={`lesson:${lessonId}`} role={role} initial={{ mic: wantMic, cam: wantCam }} onEnd={(r) => { setJoined(false); setEnded(r); }} />;

  return (
    <div className="min-h-[100dvh] bg-slate-900 px-4 py-6 text-white">
      <div className="mx-auto max-w-lg space-y-4">
        <Link to={roomBackPath(role)} className="text-sm text-slate-300 hover:text-white">
          ← 戻る
        </Link>
        <h1 className="text-xl font-bold">リフレクションのルーム</h1>
        {error && <p className="rounded-lg bg-red-500/20 px-3 py-2 text-sm text-red-200">{error}</p>}
        {view && (
          <>
            <div className="rounded-2xl bg-slate-800 p-4">
              <div className="text-2xl font-bold">
                {jstHHMM(view.startAt)}〜{jstHHMM(view.endAt)} {view.subjectName}
              </div>
              <div className="mt-1 text-sm text-slate-300">
                {formatDateTime(view.startAt).replace(/\s?\d{2}:\d{2}$/, "")}　講師 {view.teacherName}　生徒 {view.studentName}
              </div>
              <div className="mt-3 text-sm">
                {view.inside.length === 0 ? (
                  <span className="text-slate-400">まだ誰も入っていません</span>
                ) : (
                  <span>入室中: {view.inside.map((p) => `${ROLE_LABEL[p.role]} ${p.name}`).join("、")}</span>
                )}
              </div>
            </div>
            <Preview mic={wantMic} cam={wantCam} onMic={setWantMic} onCam={setWantCam} />
            {view.flow.teacherElsewhere && role !== "TEACHER" && !view.inside.some((p) => p.role === "TEACHER") && (
              <p className="rounded-lg bg-amber-500/20 px-3 py-2 text-sm text-amber-100">
                講師は前の授業（{jstHHMM(view.flow.teacherElsewhere.startAt)}〜）が延びています。入室して少しお待ちください。
              </p>
            )}
            {view.blockedReason ? (
              <p className="rounded-lg bg-amber-500/20 px-3 py-3 text-center text-amber-100">{view.blockedReason}</p>
            ) : (
              <button type="button" onClick={() => setJoined(true)} className="w-full rounded-xl bg-sky-500 px-4 py-4 text-lg font-bold hover:bg-sky-400">
                入室する
              </button>
            )}
            {role === "ADMIN" && <p className="text-xs text-slate-400">管理者が入室すると、講師と生徒の画面に「管理者が入室しています」と出ます。録画・スナップショットはしません。</p>}
            <p className="text-xs text-slate-400">
              ルームには開始の少し前から入れます。終了時刻を過ぎて講師と生徒の両方が退室すると、しばらくして閉じます。ホワイトボードとチャットは保存されません。
            </p>
          </>
        )}
      </div>
    </div>
  );
}
