/**
 * 管理者の画面の枠（左のメニュー。スマホでは開閉する）と、メニューの中身（ADMIN_NAV）
 */
import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../auth";
import { UnreadBadge, useChatUnread } from "../../chat/useChatUnread";
import {
  BookIcon,
  CalendarIcon,
  ChatIcon,
  NoteIcon,
  QuestionIcon,
  ClockIcon,
  CloseIcon,
  InboxIcon,
  LinkIcon,
  LogoutIcon,
  MailIcon,
  MenuIcon,
  PanelIcon,
  SettingsIcon,
  PauseIcon,
  PhoneIcon,
  CloudIcon,
  UploadIcon,
  UsersIcon,
  VideoIcon,
  DoorIcon,
  HomeIcon,
} from "../../icons";

/** systemOnly: システム管理者（4桁）だけに出す */
type Item = { to: string; label: string; icon: ComponentType<SVGProps<SVGSVGElement>>; chat?: boolean; systemOnly?: boolean };

/** 管理者のメニュー。よく使うものを上に、設定は下にまとめる */
export const ADMIN_NAV: { group: string; items: Item[] }[] = [
  {
    group: "毎週の作業",
    items: [
      { to: "/admin/schedule", label: "日程調整", icon: CalendarIcon },
      { to: "/admin/submissions", label: "提出状況", icon: InboxIcon },
      { to: "/admin/week-off", label: "今週休み", icon: PauseIcon },
      { to: "/admin/attendance", label: "勤怠", icon: ClockIcon },
      { to: "/admin/specials", label: "特別授業", icon: VideoIcon },
    ],
  },
  {
    group: "やりとり",
    items: [
      { to: "/admin/chat", label: "チャット", icon: ChatIcon, chat: true },
      { to: "/admin/questions", label: "質問", icon: QuestionIcon },
      { to: "/admin/reflections", label: "振り返り", icon: NoteIcon },
      { to: "/admin/rooms", label: "ルーム・自習室", icon: VideoIcon },
    ],
  },
  {
    group: "生徒・講師",
    items: [
      { to: "/admin/users", label: "生徒・講師の一覧", icon: UsersIcon },
      { to: "/admin/assignments", label: "担当講師", icon: LinkIcon },
      { to: "/admin/import", label: "CSV取り込み", icon: UploadIcon, systemOnly: true },
    ],
  },
  {
    group: "設定",
    items: [
      { to: "/admin/settings", label: "曜日・時間・締め切り", icon: SettingsIcon },
      { to: "/admin/subjects", label: "教科", icon: BookIcon },
      { to: "/admin/space-settings", label: "ルーム・自習室の設定", icon: DoorIcon },
      { to: "/admin/line", label: "LINE連携", icon: PhoneIcon },
      { to: "/admin/external", label: "外部サービス", icon: CloudIcon },
      { to: "/admin/notifications", label: "通知の記録", icon: MailIcon },
    ],
  },
];

const SUB_TITLES: [RegExp, string][] = [
  [/^\/admin\/schedule\/new/, "リフレクションの追加"],
  [/^\/admin\/schedule\/lessons\//, "リフレクションの編集"],
];

function titleOf(pathname: string): string {
  for (const [re, t] of SUB_TITLES) if (re.test(pathname)) return t;
  for (const g of ADMIN_NAV) for (const i of g.items) if (pathname === i.to || pathname.startsWith(`${i.to}/`)) return i.label;
  return "";
}

const COLLAPSE_KEY = "admin-nav-collapsed";

/**
 * 管理者の画面の枠（PC前提）。
 * 広い画面: 左のメニュー（たためる）。狭い画面: 左上のボタンで開くメニュー。表を広く使えるようにする。
 */
export function AdminLayout() {
  const { me, logout } = useAuth();
  const { pathname } = useLocation();
  const unread = useChatUnread();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === "1");
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0"), [collapsed]);
  const title = titleOf(pathname);

  const nav = (compact: boolean) => (
    <nav aria-label="管理者のメニュー" className="flex-1 space-y-5 overflow-y-auto px-2 py-4">
      {ADMIN_NAV.map((g) => (
        <div key={g.group}>
          {!compact && <div className="mb-1 px-3 text-[11px] font-semibold tracking-wide text-slate-400">{g.group}</div>}
          {compact && <div className="mx-3 mb-2 border-t border-slate-200" />}
          <ul className="space-y-0.5">
            {g.items.filter((i) => !i.systemOnly || me?.role === "ADMIN").map((i) => (
              <li key={i.to}>
                <NavLink
                  to={i.to}
                  title={compact ? i.label : undefined}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                      isActive ? "bg-sky-600 text-white" : "text-slate-700 hover:bg-slate-100"
                    } ${compact ? "justify-center" : ""}`
                  }
                >
                  <span className="relative shrink-0 text-lg">
                    <i.icon />
                    {compact && i.chat && unread > 0 && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-500" />}
                  </span>
                  {!compact && (
                    <span className="truncate">
                      {i.label}
                      {i.chat && <UnreadBadge count={unread} />}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  const footer = (compact: boolean) => (
    <div className="border-t border-slate-200 p-2">
      {!compact && me && (
        <div className="px-3 py-1 text-xs text-slate-500">
          管理者 {me.familyName} {me.givenName}
        </div>
      )}
      {me?.role === "TEACHER" && (
        <NavLink
          to="/teacher"
          title="講師の画面へ"
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 ${compact ? "justify-center" : ""}`}
        >
          <HomeIcon className="text-lg" />
          {!compact && "講師の画面へ"}
        </NavLink>
      )}
      <button
        type="button"
        onClick={logout}
        title="ログアウト"
        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 ${compact ? "justify-center" : ""}`}
      >
        <LogoutIcon className="text-lg" />
        {!compact && "ログアウト"}
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      {/* 広い画面のメニュー */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white lg:flex ${collapsed ? "w-16" : "w-56"}`}
      >
        <div className={`flex h-14 items-center border-b border-slate-200 px-3 ${collapsed ? "justify-center" : "justify-between"}`}>
          {!collapsed && <span className="px-1 text-sm font-bold text-sky-800">生徒管理</span>}
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="rounded-lg p-2 text-lg text-slate-500 hover:bg-slate-100"
            aria-label={collapsed ? "メニューを広げる" : "メニューをたたむ"}
            title={collapsed ? "メニューを広げる" : "メニューをたたむ"}
          >
            <PanelIcon />
          </button>
        </div>
        {nav(collapsed)}
        {footer(collapsed)}
      </aside>

      {/* 狭い画面のメニュー（左上のボタンで開く） */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="メニュー">
          <button type="button" className="absolute inset-0 bg-slate-900/30" aria-label="メニューを閉じる" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-3">
              <span className="px-1 text-sm font-bold text-sky-800">生徒管理</span>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-lg text-slate-500 hover:bg-slate-100" aria-label="メニューを閉じる">
                <CloseIcon />
              </button>
            </div>
            {nav(false)}
            {footer(false)}
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-slate-200 bg-white/90 px-3 backdrop-blur lg:px-6">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-lg p-2 text-xl text-slate-600 hover:bg-slate-100 lg:hidden"
            aria-label="メニューを開く"
          >
            <MenuIcon />
          </button>
          <h1 className="text-lg font-bold">{title}</h1>
        </header>
        <main className="mx-auto max-w-[1600px] space-y-6 p-3 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
