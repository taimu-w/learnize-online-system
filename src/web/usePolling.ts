import { useEffect, useRef } from "react";

/**
 * 一定の間隔で fn を呼ぶ（画面の情報を読み直す）。
 * - タブが隠れているあいだは呼ばない。タブに戻ったら、すぐに1回呼ぶ
 * - enabled が false のあいだは止める（例: ルームに入っているあいだ）
 * - 最初の1回は呼ばない（画面を開いたときの読み込みは、それぞれの画面で行う）
 * fn は毎回新しい関数でもよい（最新のものを呼ぶ）
 */
export function usePolling(fn: () => void, ms: number, enabled = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => {
      if (document.visibilityState !== "hidden") ref.current();
    }, ms);
    const onVisible = () => document.visibilityState === "visible" && ref.current();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms, enabled]);
}
