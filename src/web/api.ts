import type { ApiError, MeResponse } from "../shared/api";

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public body: ApiError,
  ) {
    super(body.message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiRequestError(res.status, {
      error: data.error ?? "ERROR",
      message: data.message ?? "通信に失敗しました",
      lockedUntil: data.lockedUntil,
    });
  }
  return data as T;
}

export const api = {
  me: () => request<MeResponse>("GET", "/api/auth/me"),
  login: (code: string, password: string) => request<MeResponse>("POST", "/api/auth/login", { code, password }),
  register: (input: { code: string; familyNameKana: string; givenNameKana: string; password: string }) =>
    request<MeResponse>("POST", "/api/auth/register", input),
  logout: () => request<{ ok: true }>("POST", "/api/auth/logout", {}),
  adminUsers: () =>
    request<
      {
        id: string;
        role: "STUDENT" | "TEACHER";
        loginCode: string;
        familyName: string;
        givenName: string;
        registered: boolean;
        locked: boolean;
      }[]
    >("GET", "/api/admin/users"),
  resetPassword: (id: string) => request<{ ok: true }>("POST", `/api/admin/users/${id}/reset-password`, {}),
};

/** ロック解除の時刻を「HH:mm」で表す（日本時間） */
export function formatLockedUntil(iso?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });
}
