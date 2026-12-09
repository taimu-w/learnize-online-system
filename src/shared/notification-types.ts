export interface NotificationRow {
  id: string;
  kind: string;
  toEmail: string;
  name: string;
  subject: string;
  body: string;
  createdAt: string;
  sentAt: string | null;
  status: "PENDING" | "SENT" | "FAILED" | "NOT_CONFIGURED" | "SWITCHED_OFF";
  error: string | null;
}

export interface NotificationsView {
  mailConfigured: boolean;
  rows: NotificationRow[];
  /** 最後の学年の更新（なければ null） */
  gradePromotion: { ranAt: string; year: number; promoted: number; unknown: { loginCode: string; name: string; grade: string }[] } | null;
}
