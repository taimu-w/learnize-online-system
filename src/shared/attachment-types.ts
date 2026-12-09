/** 質問・回答の添付（画像・PDF） */

export interface AttachmentDto {
  id: string;
  fileName: string;
  contentType: string;
  /** バイト */
  size: number;
  /** 保存期間を過ぎて消した */
  expired: boolean;
  /** 見る・ダウンロードするURL（アプリのサーバーが確認してから R2 に案内する） */
  url: string;
}

/** 添付を付ける画面に出す設定 */
export interface AttachmentConfig {
  /** 保存先（R2）が設定されているか。false なら添付の欄を出さない */
  enabled: boolean;
  maxFileMB: number;
  /** 1回の質問・回答に付けられる数 */
  maxFiles: number;
  retentionDays: number;
}

/** 管理者に見せる使用量 */
export interface AttachmentUsage {
  enabled: boolean;
  /** いま R2 に置いている合計（バイト） */
  storedBytes: number;
  storageLimitMB: number;
  /** 今月（日本時間）に保存したファイルの数 */
  monthlyFiles: number;
  monthlyFileLimit: number;
}

/** 受け付けるファイル */
export const ATTACHMENT_ACCEPT = "image/jpeg,image/png,image/gif,image/webp,application/pdf";
