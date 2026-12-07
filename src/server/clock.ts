/** 現在時刻を返す関数。テストで時刻を進められるように差し替え可能にする */
export type Clock = () => Date;
export const systemClock: Clock = () => new Date();
