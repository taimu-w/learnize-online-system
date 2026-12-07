import type { ComponentType, SVGProps } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth";
import { EditIcon, HomeIcon, SettingsIcon } from "../icons";
import { ROLE_LABEL } from "../../shared/roles";

type NavItem = { to: string; label: string; title: string; icon: ComponentType<SVGProps<SVGSVGElement>>; end?: boolean };

export function userNav(role: "STUDENT" | "TEACHER"): NavItem[] {
  const base = role === "STUDENT" ? "/student" : "/teacher";
  return [
    { to: base, label: "ホーム", title: "授業の予定", icon: HomeIcon, end: true },
    role === "STUDENT"
      ? { to: `${base}/submit`, label: "予定の提出", title: "予定の提出", icon: EditIcon }
      : { to: `${base}/shift`, label: "シフト提出", title: "シフトの提出", icon: EditIcon },
    { to: `${base}/settings`, label: "設定", title: "設定", icon: SettingsIcon },
  ];
}

/**
 * 生徒・講師の画面の枠（スマホ前提）。
 * 上は画面の名前だけの細いバー、切り替えは画面の下に固定したナビ（親指で押せる位置）。
 */
export function HomeLayout() {
  const { me } = useAuth();
  const { pathname } = useLocation();
  if (!me || me.role === "ADMIN") return null;
  const items = userNav(me.role);
  const current = [...items].sort((a, b) => b.to.length - a.to.length).find((i) => pathname === i.to || pathname.startsWith(`${i.to}/`));
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-12 max-w-md items-center justify-between px-4">
          <h1 className="text-base font-bold">{current?.title ?? ""}</h1>
          <span className="flex items-center gap-2 text-xs text-slate-600">
            <span className="rounded bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-800">{ROLE_LABEL[me.role]}</span>
            {`${me.familyName} ${me.givenName}`.trim()}
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-md px-3 pb-28 pt-4">
        <Outlet />
      </main>
      <nav
        aria-label="メニュー"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto grid max-w-md grid-cols-3">
          {items.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              end={i.end}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${isActive ? "text-sky-700" : "text-slate-500"}`
              }
            >
              {({ isActive }) => (
                <>
                  <span className={`flex h-7 w-12 items-center justify-center rounded-full text-xl ${isActive ? "bg-sky-100" : ""}`}>
                    <i.icon />
                  </span>
                  {i.label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
