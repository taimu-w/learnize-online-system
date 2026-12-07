/** LINE 連携（後のリリース2） */
export interface MyLineView {
  /** サーバーに LINE の設定があるか（無ければ連携できない） */
  configured: boolean;
  /** 友だち追加のURL（塾長が設定。空なら未設定） */
  friendUrl: string;
  linked: boolean;
  linkedAt: string | null;
  /** 有効な連携コード（出していなければ null） */
  code: { code: string; expiresAt: string } | null;
}

export interface AdminLineView {
  configured: boolean;
  /** 今月 LINE で送った通数（無料のコミュニケーションプランは月200通まで） */
  sentThisMonth: number;
  users: { id: string; role: "STUDENT" | "TEACHER"; loginCode: string; name: string; linked: boolean; linkedAt: string | null }[];
}

/** 無料のコミュニケーションプランの月の上限 */
export const LINE_FREE_MONTHLY_LIMIT = 200;
