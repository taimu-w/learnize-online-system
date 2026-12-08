/**
 * 特別授業のルーム（講師・対象の生徒・塾長。通話は Daily）。
 * 入る前の画面で入れるか確かめ、サーバーから受け取った期限の短いトークンで Daily の画面を埋め込む。
 * 入退室は、この画面からの「まだいます」の合図（30秒ごと）と、出るときの合図で記録する（勤怠の延長と、無料枠の目安）
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { formatDateTime } from "../format";
import { Card, Notice } from "../ui";
import type { SpecialJoinResult, SpecialRoomView } from "../../shared/special-types";
import { ROLE_LABEL, type Role } from "../../shared/roles";
import { toJst } from "../../shared/time";

const hhmm = (iso: string) => {
  const p = toJst(new Date(iso));
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};
const HEARTBEAT_MS = 30_000;
const backPath = (role: Role) => (role === "ADMIN" ? "/admin/specials" : role === "TEACHER" ? "/teacher" : "/student");

export function SpecialRoomPage() {
  const { id = "" } = useParams();
  const { me } = useAuth();
  const [view, setView] = useState<SpecialRoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [call, setCall] = useState<SpecialJoinResult | null>(null);
  const [left, setLeft] = useState(false);
  const visitRef = useRef<string | null>(null);

  const load = useCallback(() => {
    api.specials
      .room(id)
      .then((v) => {
        setView(v);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, [id]);
  useEffect(() => {
    if (call) return;
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load, call]);

  // 入っている間: 30秒ごとに合図。画面を閉じたら退室の合図
  useEffect(() => {
    if (!call) return;
    visitRef.current = call.visitId;
    const t = setInterval(() => {
      api.specials.heartbeat(call.visitId).catch(() => {});
    }, HEARTBEAT_MS);
    const onHide = () => api.specials.leave(call.visitId);
    window.addEventListener("pagehide", onHide);
    return () => {
      clearInterval(t);
      window.removeEventListener("pagehide", onHide);
      api.specials.leave(call.visitId);
      visitRef.current = null;
    };
  }, [call]);

  if (!me) return null;

  const join = async () => {
    setJoining(true);
    setError(null);
    try {
      setCall(await api.specials.join(id));
      setLeft(false);
    } catch (e) {
      setError((e as Error).message);
      load();
    } finally {
      setJoining(false);
    }
  };

  if (call)
    return (
      <div className="flex h-[100dvh] flex-col bg-slate-900">
        <div className="flex items-center justify-between gap-2 px-3 py-2 text-white">
          <div className="min-w-0 truncate text-sm">
            <span className="font-bold">⭐ {view?.title ?? "特別授業"}</span>
            {view && (
              <span className="ml-2 text-slate-300">
                {hhmm(view.startAt)}〜{hhmm(view.endAt)}
              </span>
            )}
          </div>
          <button
            className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold hover:bg-red-700"
            onClick={() => {
              setCall(null);
              setLeft(true);
            }}
          >
            退室する
          </button>
        </div>
        <iframe
          title="特別授業のビデオ通話"
          src={`${call.url}?t=${encodeURIComponent(call.token)}`}
          allow="camera; microphone; fullscreen; display-capture; autoplay; speaker-selection"
          className="w-full flex-1 border-0"
        />
      </div>
    );

  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 py-6">
      <Link to={backPath(me.role)} className="text-sm text-sky-700 hover:underline">
        ← もどる
      </Link>
      {error && <Notice kind="error">{error}</Notice>}
      {left && <Notice kind="info">退室しました。</Notice>}
      {view && (
        <Card>
          <div className="text-xs font-semibold text-violet-700">特別授業</div>
          <h1 className="text-xl font-bold">{view.title}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {formatDateTime(view.startAt)}〜{hhmm(view.endAt)}
            {view.subjectName && ` ／ ${view.subjectName}`}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            講師: {view.teacherName} ／ 生徒 {view.studentCount}人
          </p>
          {view.inside.length > 0 && (
            <p className="mt-2 text-xs text-slate-500">
              いまルームにいる人: {view.inside.map((p) => (p.role === "ADMIN" ? "塾長" : `${p.name}（${ROLE_LABEL[p.role]}）`)).join("、")}
            </p>
          )}
          <div className="mt-4">
            {!view.dailyConfigured ? (
              <Notice kind="info">特別授業のルームは準備中です（ビデオ通話の設定がまだです）。塾長に連絡してください。</Notice>
            ) : view.blockedReason ? (
              <Notice kind="info">{view.blockedReason}</Notice>
            ) : (
              <button
                disabled={joining}
                onClick={join}
                className="w-full rounded-xl bg-violet-600 px-4 py-3 font-bold text-white hover:bg-violet-700 disabled:opacity-50"
              >
                {joining ? "準備しています…" : "🎥 ルームに入る"}
              </button>
            )}
          </div>
          <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-slate-500">
            <li>録画はしません。</li>
            <li>画面共有は講師だけが使えます。{me.role === "ADMIN" && "塾長はカメラを切って入ります。"}</li>
            <li>入ったあと、カメラとマイクの使用を許可してください。</li>
            <li>終わったら「退室する」を押してください（ルームの入退室が勤怠の延長に使われます）。</li>
          </ul>
        </Card>
      )}
    </div>
  );
}
