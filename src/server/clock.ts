/** 現在時刻を返す関数。テストで時刻を進められるように差し替え可能にする */
export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

/**
 * 開発用: 指定の日時から進む時計（締め切りの前後を画面で試すため）。
 * 本番では使わない（index.ts で NODE_ENV が production のときは無視する）。
 */
export function offsetClock(start: Date): Clock {
  const offset = start.getTime() - Date.now();
  return () => new Date(Date.now() + offset);
}
