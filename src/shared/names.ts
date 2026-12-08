/** 人の名前の表示（画面とサーバーで共通） */

/** 「姓 名」。どちらかが空なら空白を残さない */
export const fullName = (u: { familyName: string; givenName: string }): string => `${u.familyName} ${u.givenName}`.trim();
