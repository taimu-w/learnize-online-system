/**
 * 生徒・講師の「設定」の画面
 */
import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { ChevronRightIcon, LogoutIcon, VideoIcon } from "../icons";
import { CalendarFeedCard } from "./CalendarFeedCard";
import { LineLinkCard } from "./LineLinkCard";
import { MyPage } from "./MyPage";
import { NotifyPrefsCard } from "./NotifyPrefsCard";

/** 生徒・講師の「設定」: LINE連携、通知の受け取り方、カレンダーの購読 URL、マイページ（登録されている情報・メールアドレス）、ログアウト */
export function UserSettingsPage() {
  const { me, logout } = useAuth();
  if (!me || me.role === "ADMIN") return null;
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-500">お知らせの受け取り</h2>
        <LineLinkCard role={me.role} />
        <NotifyPrefsCard />
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-500">カレンダー</h2>
        <CalendarFeedCard role={me.role} />
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-500">ルーム・自習室</h2>
        <Link to="/device-check" className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50">
          <VideoIcon className="text-xl text-sky-600" />
          <span className="flex-1">
            <span className="block font-semibold">音声・ビデオのテスト</span>
            <span className="block text-xs text-slate-500">カメラ・マイク・スピーカーが使えるか確かめる</span>
          </span>
          <ChevronRightIcon className="text-slate-400" />
        </Link>
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-500">マイページ</h2>
        <MyPage />
      </section>
      <button
        type="button"
        onClick={logout}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-sm font-semibold text-red-600 shadow-sm ring-1 ring-slate-200"
      >
        <LogoutIcon className="text-lg" />
        ログアウト
      </button>
    </div>
  );
}
