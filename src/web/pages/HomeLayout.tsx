import type { ReactNode } from "react";
import { useAuth } from "../auth";
import { ROLE_LABEL } from "../../shared/roles";

export function HomeLayout({ children }: { children: ReactNode }) {
  const { me, logout } = useAuth();
  if (!me) return null;
  const name = `${me.familyName} ${me.givenName}`.trim();
  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
        <div className="text-sm">
          <span className="mr-2 rounded bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800">{ROLE_LABEL[me.role]}</span>
          {name}
        </div>
        <button onClick={logout} className="text-sm text-slate-600 underline">
          ログアウト
        </button>
      </header>
      <main className={`mx-auto px-4 py-6 ${me.role === "ADMIN" ? "max-w-5xl" : "max-w-md"}`}>{children}</main>
    </div>
  );
}
