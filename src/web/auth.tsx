/**
 * ログインの状態（自分の情報）を画面全体で共有する（AuthProvider / useAuth）
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { MeResponse } from "../shared/api";
import { api } from "./api";

interface AuthState {
  me: MeResponse | null;
  loading: boolean;
  setMe: (me: MeResponse | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .me()
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setLoading(false));
  }, []);

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    setMe(null);
  }, []);

  return <AuthContext.Provider value={{ me, loading, setMe, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("AuthProvider の外で useAuth を使っています");
  return ctx;
}

/**
 * 役割ごとのホーム。adminPath を渡すと、管理者だけそこに戻す
 * （例: ルームから戻るとき、管理者は「ルームの状況」へ）
 */
export function homePath(role: MeResponse["role"], adminPath = "/admin"): string {
  return role === "ADMIN" ? adminPath : role === "TEACHER" ? "/teacher" : "/student";
}
