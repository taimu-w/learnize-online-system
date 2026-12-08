/**
 * 画面とサーバーで共通の型: 通知の記録
 */
export interface NotificationRow {
  id: string;
  kind: string;
  /** EMAIL / LINE（LINE で送れずメールにした場合は EMAIL で、error に記録） */
  channel: "EMAIL" | "LINE";
  toEmail: string;
  name: string;
  subject: string;
  body: string;
  createdAt: string;
  sentAt: string | null;
  status: "PENDING" | "SENT" | "FAILED" | "NOT_CONFIGURED";
  error: string | null;
}

export interface NotificationsView {
  mailConfigured: boolean;
  lineConfigured: boolean;
  rows: NotificationRow[];
  /** 最後の学年の更新（なければ null） */
  gradePromotion: { ranAt: string; year: number; promoted: number; unknown: { loginCode: string; name: string; grade: string }[] } | null;
}
