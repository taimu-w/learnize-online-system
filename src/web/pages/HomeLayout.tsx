/**
 * 生徒・講師の画面の枠（上のメニュー・下のタブ）と、そのメニューの中身（userNav）
 */
import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth";
import { UnreadBadge, useChatUnread } from "../chat/useChatUnread";
import { AvatarSpaceIcon, ChatIcon, ClockIcon, CloseIcon, EditIcon, GridIcon, HomeIcon, NoteIcon, PanelIcon, QuestionIcon, SettingsIcon } from "../icons";
import { ROLE_LABEL } from "../../shared/roles";
import { fullName } from "../../shared/names";

type NavItem = {
  to: string;
  label: string;
  title: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  end?: boolean;
  /** 画面の下のナビに出す（出さないものは「メニュー」の中） */
  primary?: boolean;
  chat?: boolean;
};

export function userNav(role: "STUDENT" | "TEACHER", isAdmin = false): NavItem[] {
  const base = role === "STUDENT" ? "/student" : "/teacher";
  return [
    { to: base, label: "ホーム", title: "授業の予定", icon: HomeIcon, end: true, primary: true },
    role === "STUDENT"
      ? { to: `${base}/submit`, label: "予定の提出", title: "予定の提出", icon: EditIcon, primary: true }
      : { to: `${base}/shift`, label: "シフト提出", title: "シフトの提出", icon: EditIcon, primary: true },
    { to: `${base}/reflections`, label: "振り返り", title: "振り返り", icon: NoteIcon, primary: true },
    { to: `${base}/chat`, label: "チャット", title: "チャット", icon: ChatIcon, primary: true, chat: true },
    { to: `${base}/questions`, label: "質問", title: "質問", icon: QuestionIcon },
    { to: "/study", label: "自習室", title: "自習室", icon: AvatarSpaceIcon },
    ...(role === "TEACHER" ? [{ to: `${base}/attendance`, label: "勤怠", title: "勤怠", icon: ClockIcon }] : []),
    { to: `${base}/settings`, label: "設定", title: "設定", icon: SettingsIcon },
    // 管理者権限を持つ講師は、ここから管理者の画面へ
    ...(role === "TEACHER" && isAdmin ? [{ to: "/admin", label: "管理画面", title: "管理画面", icon: PanelIcon }] : []),
  ];
}

const matches = (pathname: string, i: NavItem) => (i.end ? pathname === i.to : pathname === i.to || pathname.startsWith(`${i.to}/`));

/**
 * 生徒・講師の画面の枠。
 * スマホ: 上は画面の名前だけの細いバー。よく使う画面は画面の下に固定したナビ、それ以外（質問・勤怠・設定）は「メニュー」から開く。
 * タブレット・PC（md 以上）: 左に全部の画面を並べたメニューを出し、下のナビは出さない。中身は広めに使う。
 */
export function HomeLayout() {
  const { me } = useAuth();
  const { pathname } = useLocation();
  const unread = useChatUnread();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  if (!me || me.role === "ADMIN") return null;
  const items = userNav(me.role, me.isAdmin);
  const current = items.find((i) => matches(pathname, i));
  const primary = items.filter((i) => i.primary);
  const secondary = items.filter((i) => !i.primary);
  const inMenu = secondary.some((i) => matches(pathname, i));
  const settings = items.find((i) => i.to.endsWith("/settings"))!;

  return (
    <div className="min-h-screen bg-slate-50 md:flex">
      {/* タブレット・PC の左のメニュー */}
      <aside className="sticky top-0 hidden h-screen w-52 shrink-0 flex-col border-r border-slate-200 bg-white md:flex lg:w-60">
        <div className="flex h-14 items-center border-b border-slate-200 px-4">
          <span className="text-sm font-bold text-sky-800">生徒管理</span>
        </div>
        <nav aria-label="メニュー" className="flex-1 overflow-y-auto px-2 py-4">
          <ul className="space-y-0.5">
            {items.map((i) => (
              <li key={i.to}>
                <NavLink
                  to={i.to}
                  end={i.end}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${isActive ? "bg-sky-600 text-white" : "text-slate-700 hover:bg-slate-100"}`
                  }
                >
                  <i.icon className="shrink-0 text-lg" />
                  <span className="truncate">
                    {i.title}
                    {i.chat && <UnreadBadge count={unread} />}
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-1">
            <span className="rounded bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-800">{ROLE_LABEL[me.role]}</span>
            {me.isAdmin && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">管理者</span>}
          </div>
          <div className="mt-1 truncate text-sm text-slate-700">{fullName(me)}</div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
          <div className="mx-auto flex h-12 max-w-md items-center justify-between gap-2 px-4 md:h-14 md:max-w-3xl md:px-6 xl:max-w-4xl">
            <h1 className="truncate text-base font-bold md:text-lg">{current?.title ?? ""}</h1>
            <div className="flex shrink-0 items-center gap-1 text-xs text-slate-600 md:hidden">
              <span className="rounded bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-800">{ROLE_LABEL[me.role]}</span>
              {me.isAdmin && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">管理者</span>}
              <span className="max-w-24 truncate">{fullName(me)}</span>
              <Link to={settings.to} aria-label="設定" className="ml-1 rounded-full p-1.5 text-lg text-slate-500 hover:bg-slate-100">
                <SettingsIcon />
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-md px-3 pb-28 pt-4 md:max-w-3xl md:px-6 md:pb-10 md:pt-6 xl:max-w-4xl">
          <Outlet />
        </main>
      </div>

      {menuOpen && (
        <div className="fixed inset-0 z-30 md:hidden" role="dialog" aria-modal="true" aria-label="メニュー">
          <button type="button" aria-label="メニューを閉じる" className="absolute inset-0 bg-slate-900/30" onClick={() => setMenuOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 mx-auto max-w-md rounded-t-3xl bg-white p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-500">メニュー</span>
              <button type="button" onClick={() => setMenuOpen(false)} className="rounded-full p-1.5 text-lg text-slate-500 hover:bg-slate-100" aria-label="閉じる">
                <CloseIcon />
              </button>
            </div>
            <ul className="grid grid-cols-3 gap-2">
              {items.map((i) => (
                <li key={i.to}>
                  <NavLink
                    to={i.to}
                    end={i.end}
                    className={({ isActive }) =>
                      `flex flex-col items-center gap-1 rounded-2xl px-1 py-3 text-xs font-semibold ${isActive ? "bg-sky-100 text-sky-800" : "bg-slate-50 text-slate-700"}`
                    }
                  >
                    <i.icon className="text-2xl" />
                    <span>
                      {i.label}
                      {i.chat && <UnreadBadge count={unread} />}
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <nav aria-label="よく使う画面" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5">
          {primary.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              end={i.end}
              className={({ isActive }) =>
                `relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${isActive && !menuOpen ? "text-sky-700" : "text-slate-500"}`
              }
            >
              {({ isActive }) => (
                <>
                  <span className={`flex h-7 w-12 items-center justify-center rounded-full text-xl ${isActive && !menuOpen ? "bg-sky-100" : ""}`}>
                    <i.icon />
                  </span>
                  {i.label}
                  {i.chat && unread > 0 && (
                    <span className="absolute right-[calc(50%-1.4rem)] top-1 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] font-bold leading-4 text-white">
                      {unread > 99 ? "99+" : unread}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-expanded={menuOpen}
            className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${menuOpen || inMenu ? "text-sky-700" : "text-slate-500"}`}
          >
            <span className={`flex h-7 w-12 items-center justify-center rounded-full text-xl ${menuOpen || inMenu ? "bg-sky-100" : ""}`}>
              <GridIcon />
            </span>
            {inMenu && !menuOpen ? current?.label : "メニュー"}
          </button>
        </div>
      </nav>
    </div>
  );
}
