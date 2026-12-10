/**
 * 音声・ビデオのテストの画面（/device-check）。生徒・講師は「設定」から、ルーム・会議室・自習室の入る前の画面からも開ける
 */
import { useNavigate } from "react-router-dom";
import { DeviceCheck } from "../room/DeviceCheck";

export function DeviceCheckPage() {
  const nav = useNavigate();
  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-sky-50 to-white px-4 py-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <button type="button" onClick={() => (window.history.length > 1 ? nav(-1) : nav("/"))} className="text-sm text-slate-500 hover:text-slate-800">
          ← 戻る
        </button>
        <h1 className="text-xl font-bold">音声・ビデオのテスト</h1>
        <p className="text-sm text-slate-600">授業のルーム・会議室・自習室で、カメラ・マイク・スピーカーが使えるかを確かめます。ここで選んだカメラ・マイクは、ルームでも使います。</p>
        <DeviceCheck />
      </div>
    </div>
  );
}
