/**
 * チャットの画面（生徒・講師・管理者で共通）。左に部屋の一覧、右に開いている部屋。数秒ごとに読み直す。
 * 部品は src/web/chat/（一覧 RoomList、会話 ChatRoom、相手を選ぶ PersonPicker、グループ GroupEditor）
 */
import { useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "../auth";
import { RoomList } from "../chat/RoomList";
import { ChatRoom } from "../chat/ChatRoom";

/** 生徒・講師・管理者のチャット。basePath は /student/chat など */
export function ChatPage({ basePath }: { basePath: string }) {
  const { me } = useAuth();
  const { roomId } = useParams();
  const isAdmin = !!me?.isAdmin && basePath.startsWith("/admin");
  const [listKey, setListKey] = useState(0);
  const refreshList = () => setListKey((k) => k + 1);

  if (isAdmin) {
    // 管理者は広い画面なので、一覧と会話を横に並べる（スマホでは片方ずつ）
    return (
      <div className="grid gap-4 md:grid-cols-[20rem_1fr]">
        <div className={roomId ? "hidden md:block" : ""}>
          <RoomList basePath={basePath} activeId={roomId} reloadKey={listKey} onChanged={refreshList} />
        </div>
        <div className={roomId ? "" : "hidden md:block"}>
          {roomId ? (
            <ChatRoom key={roomId} roomId={roomId} basePath={basePath} onChanged={refreshList} />
          ) : (
            <p className="rounded-2xl bg-white p-6 text-sm text-slate-500 ring-1 ring-slate-200">左の一覧からチャットを選んでください</p>
          )}
        </div>
      </div>
    );
  }
  return roomId ? (
    <ChatRoom key={roomId} roomId={roomId} basePath={basePath} onChanged={refreshList} />
  ) : (
    <RoomList basePath={basePath} reloadKey={listKey} onChanged={refreshList} />
  );
}
