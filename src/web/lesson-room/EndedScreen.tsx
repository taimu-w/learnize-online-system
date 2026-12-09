/**
 * ルームを出たあと・閉じたあとの画面（振り返りを書く・もう一度入る・ホームに戻る）
 */
import { Link, useNavigate } from "react-router-dom";
import { homePath } from "../auth";
import type { Role } from "../../shared/roles";

/** ルームから戻る先（管理者は「ルームの状況」） */
export const roomBackPath = (role: Role) => homePath(role, "/admin/rooms");

export function EndedScreen({ role, reason, lessonId, onRejoin }: { role: Role; reason: string; lessonId: string; onRejoin: () => void }) {
  const nav = useNavigate();
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-slate-900 px-4 text-white">
      <div className="w-full max-w-sm space-y-4 text-center">
        <p className="text-lg font-bold">{reason}</p>
        {role !== "ADMIN" && (
          <Link
            to={role === "TEACHER" ? `/teacher/reflections?lesson=${lessonId}` : `/student/reflections?lesson=${lessonId}`}
            className="block rounded-xl bg-sky-500 px-4 py-3 font-bold hover:bg-sky-400"
          >
            振り返りを書く
          </Link>
        )}
        <button type="button" onClick={onRejoin} className="block w-full rounded-xl bg-slate-700 px-4 py-3 font-semibold hover:bg-slate-600">
          もう一度入る
        </button>
        <button type="button" onClick={() => nav(roomBackPath(role))} className="block w-full rounded-xl px-4 py-3 text-slate-300 hover:text-white">
          ホームに戻る
        </button>
      </div>
    </div>
  );
}
