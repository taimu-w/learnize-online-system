import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../auth";
import { ROLE_LABEL } from "../../shared/roles";
import { UnreadBadge, useChatUnread } from "../chat/useChatUnread";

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
        <div className="flex items-center gap-4">
          {me.role !== "ADMIN" && (
            <NavLink
              to={me.role === "STUDENT" ? "/student/me" : "/teacher/me"}
              className={({ isActive }) => `text-sm font-semibold ${isActive ? "text-sky-800" : "text-sky-700 underline"}`}
            >
              マイページ
            </NavLink>
          )}
          <button onClick={logout} className="text-sm text-slate-600 underline">
            ログアウト
          </button>
        </div>
      </header>
      <main className={`mx-auto px-4 py-6 ${me.role === "ADMIN" ? "max-w-5xl" : "max-w-md"}`}>
        {me.role !== "ADMIN" && <UserTabs role={me.role} />}
        {children}
      </main>
    </div>
  );
}

/** 生徒・講師の画面の切り替え（授業の予定／提出／勤怠／振り返り／質問／LINE） */
function UserTabs({ role }: { role: "STUDENT" | "TEACHER" }) {
  const unread = useChatUnread();
  const tabs: { to: string; label: string; end?: boolean; badge?: number }[] =
    role === "STUDENT"
      ? [
          { to: "/student", label: "授業の予定", end: true },
          { to: "/student/submit", label: "予定の提出" },
          { to: "/student/reflections", label: "振り返り" },
          { to: "/student/questions", label: "質問" },
          { to: "/student/chat", label: "チャット", badge: unread },
          { to: "/student/line", label: "LINE" },
        ]
      : [
          { to: "/teacher", label: "授業の予定", end: true },
          { to: "/teacher/shift", label: "シフト" },
          { to: "/teacher/attendance", label: "勤怠" },
          { to: "/teacher/reflections", label: "振り返り" },
          { to: "/teacher/questions", label: "質問" },
          { to: "/teacher/chat", label: "チャット", badge: unread },
          { to: "/teacher/line", label: "LINE" },
        ];
  return (
    <nav className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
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
          <UnreadBadge count={t.badge ?? 0} />
        </NavLink>
      ))}
    </nav>
  );
}
