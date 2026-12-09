/**
 * 管理者: その日のルームの状況（だれが入っているか、入退室の記録）
 */
import { Fragment, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { formatDay } from "../../format";
import { Card, Notice } from "../../ui";
import { addDays, jstHHMM, toJst } from "../../../shared/time";
import { ROLE_LABEL } from "../../../shared/roles";
import type { AdminRoomRow, AdminRoomsView } from "../../../shared/room-types";
import { usePolling } from "../../usePolling";
import { BuildingIcon } from "../../icons";

function StateBadge({ r }: { r: AdminRoomRow }) {
  if (r.lessonStatus === "ABSENT") return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">欠席</span>;
  if (r.lessonStatus === "CANCELLED") return <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">取消</span>;
  if (r.inClass) return <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">授業中</span>;
  if (r.state === "open") return <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800">開いている</span>;
  if (r.state === "before") return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{jstHHMM(r.opensAt)} から</span>;
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">閉じた</span>;
}

/** 管理者: リフレクションのルームの状況（誰が入っているか、授業中か）と自習室。ルームに入室できる */
export function RoomsPage() {
  const [date, setDate] = useState(() => toJst(new Date()).dateKey);
  const [v, setV] = useState<AdminRoomsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    api.rooms
      .admin(date)
      .then((x) => {
        setV(x);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  }, [date]);
  useEffect(load, [load]);
  usePolling(load, 10_000);
  const d = formatDay(date);

  return (
    <div className="space-y-4">
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="rounded-lg px-3 py-1.5 ring-1 ring-slate-300 hover:bg-slate-50" onClick={() => setDate(addDays(date, -1))}>
          ‹ 前の日
        </button>
        <span className="text-lg font-bold">
          {d.md}（{d.wd}）
        </span>
        <button type="button" className="rounded-lg px-3 py-1.5 ring-1 ring-slate-300 hover:bg-slate-50" onClick={() => setDate(addDays(date, 1))}>
          次の日 ›
        </button>
        <button type="button" className="rounded-lg px-3 py-1.5 text-sm text-sky-700 hover:bg-sky-50" onClick={() => setDate(toJst(new Date()).dateKey)}>
          今日
        </button>
        <span className="ml-auto text-xs text-slate-500">10秒ごとに更新</span>
      </div>

      {v && (
        <>
          <Card>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-base font-bold">自習室</span>
              {v.studyRoom.open ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">開いている（{v.studyRoom.closesAt ? jstHHMM(v.studyRoom.closesAt) : ""}まで）</span>
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">閉まっている{v.studyRoom.nextOpensAt ? `（次は ${jstHHMM(v.studyRoom.nextOpensAt)} から）` : ""}</span>
              )}
              <span className="text-sm text-slate-600">
                {v.studyRoom.people.length === 0 ? "誰もいません" : `${v.studyRoom.people.length}人: ${v.studyRoom.people.map((p) => p.name).join("、")}`}
              </span>
              <Link to="/study" className="ml-auto rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-sky-700">
                自習室に入る
              </Link>
            </div>
            {v.meetings.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-slate-100 pt-2 text-sm">
                {v.meetings.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold"><BuildingIcon className="mr-1 inline align-[-2px]" />{m.name}</span>
                    <span className="text-xs text-slate-500">
                      {m.people.length}/{m.maxPeople}人{m.people.length > 0 && `: ${m.people.map((p) => p.name).join("、")}`}
                    </span>
                    <Link to={`/meeting/${m.id}`} className="ml-auto text-xs text-sky-700 underline">
                      会議室に入る
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {!v.turnConfigured && (
            <Notice>
              通話の中継（Cloudflare TURN）は設定されていません。ほとんどの回線は P2P でつながりますが、学校・会社の回線などでつながらないときは設定してください（docs/rooms-setup.md）。
            </Notice>
          )}

          <h2 className="text-sm font-semibold text-slate-500">リフレクションのルーム</h2>
          {v.rooms.length === 0 ? (
            <Card>
              <p className="text-sm text-slate-500">この日の授業はありません。</p>
            </Card>
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2">時間</th>
                    <th className="px-3 py-2">教科</th>
                    <th className="px-3 py-2">講師</th>
                    <th className="px-3 py-2">生徒</th>
                    <th className="px-3 py-2">状態</th>
                    <th className="px-3 py-2">入室中</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {v.rooms.map((r) => (
                    <Fragment key={r.lessonId}>
                      <tr className="border-t border-slate-100 align-top">
                        <td className="whitespace-nowrap px-3 py-2 font-semibold">
                          {jstHHMM(r.startAt)}〜{jstHHMM(r.endAt)}
                        </td>
                        <td className="px-3 py-2">{r.subjectName}</td>
                        <td className="px-3 py-2">{r.teacherName}</td>
                        <td className="px-3 py-2">{r.studentName}</td>
                        <td className="px-3 py-2">
                          <StateBadge r={r} />
                          {r.studentLeftAfterEnd && <div className="mt-1 text-xs text-amber-700">生徒の退室 {jstHHMM(r.studentLeftAfterEnd)}（延長）</div>}
                        </td>
                        <td className="px-3 py-2 text-xs">{r.inside.length === 0 ? <span className="text-slate-400">—</span> : r.inside.map((p) => `${ROLE_LABEL[p.role]} ${p.name}`).join("、")}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          {r.visits.length > 0 && (
                            <button type="button" className="mr-2 text-xs text-slate-600 underline" onClick={() => setOpen(open === r.lessonId ? null : r.lessonId)}>
                              入退室の記録
                            </button>
                          )}
                          {r.state === "open" && r.lessonStatus === "CONFIRMED" && (
                            <Link to={`/room/${r.lessonId}`} className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700">
                              入室する
                            </Link>
                          )}
                        </td>
                      </tr>
                      {open === r.lessonId && (
                        <tr className="bg-slate-50">
                          <td colSpan={7} className="px-3 py-2 text-xs">
                            <ul className="space-y-0.5">
                              {r.visits.map((x, i) => (
                                <li key={i}>
                                  {ROLE_LABEL[x.role]} {x.name}: {jstHHMM(x.enteredAt)} 入室 → {x.leftAt ? `${jstHHMM(x.leftAt)} 退室` : "入室中"}
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-slate-500">
            管理者が入室すると、講師と生徒の画面に「管理者が入室しています」と出ます。録画・スナップショットはしません。生徒の退室が予定の終了より後だったときは、延長の目安として出します。
          </p>
        </>
      )}
    </div>
  );
}
