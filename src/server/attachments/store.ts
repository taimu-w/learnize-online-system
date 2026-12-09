/**
 * 添付の置き場所。本番は Cloudflare R2（S3 互換）、テストはメモリ、未設定なら「使えない」置き場所
 */
import { AwsClient } from "aws4fetch";

/**
 * 添付ファイルの置き場所。本番は Cloudflare R2（S3 と同じ形の API）。テストではメモリに置く。
 * 未設定（configured = false）なら添付は使えない（画面に出さない）。
 */
export interface FileStore {
  configured: boolean;
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** 短い時間だけ使える、ダウンロード用のURL */
  signedUrl(key: string, opts: { fileName: string; contentType: string; expiresSec: number }): Promise<string>;
}

export const notConfiguredStore: FileStore = {
  configured: false,
  put: async () => {
    throw new Error("添付の保存先が設定されていません");
  },
  delete: async () => {},
  signedUrl: async () => {
    throw new Error("添付の保存先が設定されていません");
  },
};

/** ダウンロードのときのファイル名（日本語のファイル名もそのまま出す。RFC 5987） */
export function contentDisposition(fileName: string, contentType: string): string {
  const inline = contentType.startsWith("image/") || contentType === "application/pdf";
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

/** Cloudflare R2。キー・シークレットは環境変数（R2_*）。手順は docs/r2-setup.md */
export function r2Store(cfg: R2Config): FileStore {
  const client = new AwsClient({
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const base = `https://${cfg.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(cfg.bucket)}`;
  const urlOf = (key: string) => `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
  const check = async (res: Response, what: string) => {
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`R2 の${what}に失敗しました（${res.status}）${text.slice(0, 200)}`);
    }
  };
  return {
    configured: true,
    async put(key, body, contentType) {
      const res = await client.fetch(urlOf(key), {
        method: "PUT",
        body: body as Uint8Array<ArrayBuffer>,
        headers: { "Content-Type": contentType, "Content-Length": String(body.byteLength) },
      });
      await check(res, "保存");
    },
    async delete(key) {
      const res = await client.fetch(urlOf(key), { method: "DELETE" });
      if (res.status === 404) return;
      await check(res, "削除");
    },
    async signedUrl(key, { fileName, contentType, expiresSec }) {
      const url = new URL(urlOf(key));
      url.searchParams.set("X-Amz-Expires", String(expiresSec));
      url.searchParams.set("response-content-disposition", contentDisposition(fileName, contentType));
      url.searchParams.set("response-content-type", contentType);
      const signed = await client.sign(url.toString(), { method: "GET", aws: { signQuery: true } });
      return signed.url;
    },
  };
}

export function storeFromEnv(env: {
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET?: string;
}): FileStore {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) return notConfiguredStore;
  return r2Store({ accountId: R2_ACCOUNT_ID, accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY, bucket: R2_BUCKET });
}

/** テスト用: メモリに置く */
export function memoryStore() {
  const files = new Map<string, { body: Uint8Array; contentType: string }>();
  const store: FileStore & { files: typeof files } = {
    configured: true,
    files,
    async put(key, body, contentType) {
      files.set(key, { body, contentType });
    },
    async delete(key) {
      files.delete(key);
    },
    async signedUrl(key, { expiresSec }) {
      return `https://files.example.test/${key}?expires=${expiresSec}`;
    },
  };
  return store;
}
