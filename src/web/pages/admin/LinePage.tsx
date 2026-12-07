import { Card } from "../../ui";

/**
 * 塾長: LINE連携の設定（後のリリース。docs/future/later-releases.md の「2. LINE通知」）。
 * 今は置き場所と、連携したら何が届くかの案内だけ。
 */
export function LinePage() {
  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-bold">LINE公式アカウントの接続</h2>
            <p className="mt-1 text-sm text-slate-600">
              塾のLINE公式アカウントをこのアプリにつなぐと、生徒・講師・塾長にLINEでお知らせを送れるようになります。後のリリースで、ここから設定できるようにします。
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">準備中</span>
        </div>
      </Card>

      <Card>
        <h2 className="mb-2 font-bold">LINEで送る予定のお知らせ</h2>
        <ul className="ml-5 list-disc space-y-1 text-sm">
          <li>日程の確定</li>
          <li>締め切り前の催促（講師・生徒）</li>
          <li>月曜朝の未提出の連絡</li>
          <li>当日の変更</li>
          <li>生徒の欠席連絡（講師・塾長へ）</li>
        </ul>
        <p className="mt-3 text-xs text-slate-500">
          LINEを連携していない人には、今までどおりメールで送ります。授業前のリマインドと、当日以外の確定後の変更はメールで送ります。
        </p>
      </Card>

      <Card>
        <h2 className="mb-2 font-bold">生徒・講師の連携</h2>
        <p className="text-sm text-slate-600">
          生徒・講師は、それぞれの画面の「設定」タブから自分のLINEを連携します（今は「準備中」と表示されています）。連携できるようになったら、ここで誰が連携済みかを確かめられるようにします。
        </p>
      </Card>
    </div>
  );
}
