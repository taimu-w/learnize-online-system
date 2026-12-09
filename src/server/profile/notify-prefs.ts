/**
 * 通知の受け取り方（生徒・講師が自分で決める）。読み出しと保存
 */
import type { Db } from "../db.js";
import { AppError } from "../errors.js";
import { effectivePref, lineAllowed, NOTIFY_GROUPS, type MyNotifyPrefsView, type NotifyPrefs } from "../../shared/notify-prefs.js";

export async function getNotifyPrefs(db: Db, userId: string, lineConfigured: boolean): Promise<MyNotifyPrefsView> {
  const u = await db.user.findUniqueOrThrow({ where: { id: userId } });
  const prefs = (u.notifyPrefs ?? {}) as NotifyPrefs;
  return {
    lineLinked: !!u.lineUserId,
    lineConfigured,
    rows: NOTIFY_GROUPS.filter((g) => (g.roles as readonly string[]).includes(u.role)).map((g) => ({
      key: g.key,
      label: g.label,
      ...effectivePref(prefs, g.key),
      lineAllowed: lineAllowed(g.key),
      changed: !!prefs[g.key],
    })),
  };
}

/** 保存する（送られた種類だけ置き換える。空なら塾の決まりに戻す） */
export async function saveNotifyPrefs(db: Db, userId: string, prefs: NotifyPrefs, reset: boolean) {
  for (const [group, p] of Object.entries(prefs) as [keyof NotifyPrefs, { line: boolean }][]) {
    if (p.line && !lineAllowed(group)) throw new AppError("このお知らせは LINE に変えられません（メールだけです）", 400, "LINE_NOT_ALLOWED");
  }
  const u = await db.user.findUniqueOrThrow({ where: { id: userId } });
  const next = reset ? {} : { ...((u.notifyPrefs ?? {}) as NotifyPrefs), ...prefs };
  await db.user.update({ where: { id: userId }, data: { notifyPrefs: next as Record<string, { email: boolean; line: boolean }> } });
}
