/**
 * チャットの部屋の一覧（自分が入っている部屋。管理者には、ほかの人どうしの部屋も読むだけで出す）。
 * 1対1を始める・グループを作る（管理者）もここから
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { formatDateTime } from "../format";
import { Notice, SmallButton } from "../ui";
import { usePolling } from "../usePolling";
import { type ChatRoomSummary } from "../../shared/chat-types";
import { UnreadBadge } from "./useChatUnread";
import { PersonPicker } from "./PersonPicker";
import { GroupEditor } from "./GroupEditor";

/** 一覧を読み直す間隔 */
const LIST_POLL_MS = 15_000;

export function RoomList({
  basePath,
  activeId,
  reloadKey,
  onChanged,
}: {
  basePath: string;
  activeId?: string;
  reloadKey: number;
  onChanged: () => void;
}) {
  const { me } = useAuth();
  // 管理者の画面（/admin/chat）でだけ、ほかの人どうしの部屋も出す（管理者権限を持つ講師の講師の画面では出さない）
  const isAdmin = !!me?.isAdmin && basePath.startsWith("/admin");
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<ChatRoomSummary[] | null>(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"none" | "direct" | "group">("none");

  const load = useCallback(() => {
    api.chat
      .rooms(isAdmin)
      .then((r) => {
        setRooms(r.rooms);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, [isAdmin]);
  useEffect(load, [load, reloadKey]);
  usePolling(load, LIST_POLL_MS);

  const mine = rooms?.filter((r) => r.isMember) ?? [];
  const others = rooms?.filter((r) => !r.isMember) ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-bold">チャット</h2>
        <SmallButton variant="secondary" onClick={() => setMode(mode === "direct" ? "none" : "direct")}>
          ＋ 1対1
        </SmallButton>
        {isAdmin && (
          <SmallButton variant="secondary" onClick={() => setMode(mode === "group" ? "none" : "group")}>
            ＋ グループ
          </SmallButton>
        )}
      </div>
      <Notice kind="error">{error}</Notice>
      {mode === "direct" && (
        <PersonPicker
          onCancel={() => setMode("none")}
          onPick={async (p) => {
            try {
              const r = await api.chat.openDirect(p.id);
              setMode("none");
              onChanged();
              navigate(`${basePath}/${r.roomId}`);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
      )}
      {mode === "group" && (
        <GroupEditor
          onCancel={() => setMode("none")}
          onSaved={(id) => {
            setMode("none");
            onChanged();
            navigate(`${basePath}/${id}`);
          }}
        />
      )}
      {!rooms ? (
        <p className="text-sm text-slate-500">読み込み中…</p>
      ) : (
        <>
          {mine.length === 0 && <p className="text-sm text-slate-500">まだチャットはありません。「＋ 1対1」から始められます。</p>}
          <RoomItems rooms={mine} basePath={basePath} activeId={activeId} />
          {isAdmin && others.length > 0 && (
            <>
              <h3 className="pt-2 text-sm font-semibold text-slate-600">ほかの人どうしのチャット（読むだけ）</h3>
              <RoomItems rooms={others} basePath={basePath} activeId={activeId} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function RoomItems({ rooms, basePath, activeId }: { rooms: ChatRoomSummary[]; basePath: string; activeId?: string }) {
  if (rooms.length === 0) return null;
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
      {rooms.map((r) => (
        <li key={r.id}>
          <Link to={`${basePath}/${r.id}`} className={`block px-4 py-3 hover:bg-slate-50 ${r.id === activeId ? "bg-sky-50" : ""}`}>
            <div className="flex items-center gap-2">
              {r.kind === "GROUP" && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-xs font-semibold text-violet-800">グループ</span>}
              <span className={`truncate ${r.unread > 0 ? "font-bold" : "font-medium"}`}>{r.title}</span>
              <UnreadBadge count={r.unread} />
              {r.lastMessageAt && <span className="ml-auto shrink-0 text-xs text-slate-400">{formatDateTime(r.lastMessageAt)}</span>}
            </div>
            <p className="mt-0.5 truncate text-sm text-slate-500">
              {r.lastMessage
                ? r.lastMessage.deleted
                  ? "（削除されたメッセージ）"
                  : `${r.kind === "GROUP" ? `${r.lastMessage.senderName}: ` : ""}${r.lastMessage.body.replace(/\s+/g, " ")}`
                : "まだメッセージはありません"}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
