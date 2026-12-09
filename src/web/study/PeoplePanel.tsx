/**
 * 自習室の右のパネル: いる人の一覧、自分のひとこと、今日の自分のルームへの入口
 */
import { Link } from "react-router-dom";
import { ROLE_LABEL } from "../../shared/roles";
import type { PeerInfo } from "../../shared/realtime-types";
import { AvatarFace } from "../room/AvatarParts";
import { FALLBACK_LOOK, type Door } from "./scene";
import { DoorIcon, MicOffIcon, QuietIcon } from "../icons";

export function PeoplePanel({
  peers,
  selfId,
  doors,
  statusText,
  onStatusText,
  onClose,
}: {
  peers: PeerInfo[];
  selfId: string;
  doors: Door[];
  statusText: string;
  onStatusText: (text: string) => void;
  onClose: () => void;
}) {
  return (
    <aside className="absolute inset-y-0 right-0 z-10 w-72 max-w-[85%] overflow-y-auto bg-white p-3 text-slate-900 shadow-2xl">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-bold">いる人（{peers.length}人）</span>
        <button type="button" className="text-sm text-slate-500" onClick={onClose}>
          閉じる
        </button>
      </div>
      <ul className="space-y-1.5 text-sm">
        {peers.map((p) => (
          <li key={p.id} className="flex items-center gap-2">
            <AvatarFace look={p.avatar ?? FALLBACK_LOOK} />
            <span className="min-w-0 flex-1">
              <span className="block truncate">
                {p.name}
                {p.id === selfId && "（自分）"}
                {p.role !== "STUDENT" && <span className="ml-1 text-xs text-slate-500">{ROLE_LABEL[p.role]}</span>}
              </span>
              {p.status && <span className="block truncate text-xs text-slate-500">{p.status}</span>}
            </span>
            {p.quiet && <QuietIcon className="shrink-0 text-slate-500" aria-label="話さない" role="img" />}
            {!p.media.mic && <MicOffIcon className="shrink-0 text-slate-500" aria-label="マイク オフ" role="img" />}
          </li>
        ))}
      </ul>
      <div className="mt-4 border-t border-slate-200 pt-3">
        <label className="block text-xs text-slate-600">
          ひとこと（頭の上に出ます）
          <input value={statusText} maxLength={40} onChange={(e) => onStatusText(e.target.value)} placeholder="例: 数学の課題中" className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
        </label>
      </div>
      {doors.length > 0 && (
        <div className="mt-4 border-t border-slate-200 pt-3">
          <div className="mb-1 text-xs font-bold text-slate-600">あなたのルーム</div>
          {doors.map((d) => (
            <Link key={d.lessonId} to={`/room/${d.lessonId}`} className={`mb-1 block rounded-lg px-2 py-1.5 text-sm ${d.state === "open" ? "bg-emerald-50 text-emerald-800" : "pointer-events-none bg-slate-50 text-slate-400"}`}>
              <DoorIcon className="mr-1 inline align-[-2px]" />
              {d.label}
              {d.state !== "open" && "（まだ開いていません）"}
            </Link>
          ))}
        </div>
      )}
    </aside>
  );
}
