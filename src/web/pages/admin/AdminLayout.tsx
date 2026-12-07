import { NavLink, Outlet } from "react-router-dom";
import { UnreadBadge, useChatUnread } from "../../chat/useChatUnread";

const TABS = [
  { to: "/admin/schedule", label: "日程調整" },
  { to: "/admin/submissions", label: "提出状況" },
  { to: "/admin/questions", label: "質問" },
  { to: "/admin/reflections", label: "振り返り" },
  { to: "/admin", label: "生徒・講師", end: true },
  { to: "/admin/import", label: "CSV取り込み" },
  { to: "/admin/assignments", label: "担当講師" },
  { to: "/admin/subjects", label: "教科" },
  { to: "/admin/settings", label: "曜日・時間・締め切り" },
  { to: "/admin/week-off", label: "今週休み" },
  { to: "/admin/attendance", label: "勤怠" },
  { to: "/admin/line", label: "LINE" },
  { to: "/admin/notifications", label: "通知の記録" },
  { to: "/admin/chat", label: "チャット", chat: true },
];

export function AdminLayout() {
  const unread = useChatUnread();
  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-sky-600 text-white" : "text-slate-600 hover:bg-slate-100"}`
            }
          >
            {t.label}
            {"chat" in t && <UnreadBadge count={unread} />}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
