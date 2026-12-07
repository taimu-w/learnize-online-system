import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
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
      <main className={`mx-auto px-4 py-6 ${me.role === "ADMIN" ? "max-w-5xl" : "max-w-md"}`}>
        {me.role !== "ADMIN" && <UserTabs role={me.role} />}
        {children}
      </main>
    </div>
  );
}

/** 生徒・講師の画面の切り替え（授業の予定／提出／振り返り／質問） */
function UserTabs({ role }: { role: "STUDENT" | "TEACHER" }) {
  const base = role === "STUDENT" ? "/student" : "/teacher";
  const tabs = [
    { to: base, label: "授業の予定", end: true },
    { to: role === "STUDENT" ? "/student/submit" : "/teacher/shift", label: role === "STUDENT" ? "予定の提出" : "シフトの提出" },
    { to: `${base}/reflections`, label: "振り返り" },
    { to: `${base}/questions`, label: "質問" },
  ];
  return (
    <nav className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            `rounded-lg px-1 py-2 text-center text-xs font-semibold sm:text-sm ${isActive ? "bg-white text-sky-700 shadow-sm" : "text-slate-600"}`
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
