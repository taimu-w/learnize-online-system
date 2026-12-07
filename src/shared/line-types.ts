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

/** 塾長の「設定を確かめる」の結果（秘密の値は含まない） */
export interface LineCheckView {
  configured: boolean;
  secretFormatOk: boolean;
  tokenOk: boolean;
  botName?: string;
  basicId?: string;
  error?: string;
  /** 最後に Webhook を正しく受け取った日時（サーバーの再起動で消える） */
  lastOkWebhookAt: string | null;
  /** 最後に署名が合わなかった日時 */
  lastBadSignatureAt: string | null;
}

/** 無料のコミュニケーションプランの月の上限 */
export const LINE_FREE_MONTHLY_LIMIT = 200;
