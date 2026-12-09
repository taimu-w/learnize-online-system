/**
 * チャットの未読の数（メニューの印）
 */
import { useEffect, useState } from "react";
import { api } from "../api";

/** 未読の数を一定の間隔で取りに行く（タブの印に使う） */
export function useChatUnread(intervalMs = 30_000): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.visibilityState === "hidden") return;
      api.chat
        .unread()
        .then((r) => alive && setCount(r.count))
        .catch(() => undefined);
    };
    load();
    const t = setInterval(load, intervalMs);
    // 開いたチャットを読んだら、すぐに数え直す
    window.addEventListener("chat:read", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("chat:read", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [intervalMs]);
  return count;
}

export function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="ml-1 inline-block min-w-5 rounded-full bg-red-500 px-1.5 text-center text-xs font-bold leading-5 text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}
