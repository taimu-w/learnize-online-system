import { useAuth } from "../auth";
import { LinkIcon, LogoutIcon, MailIcon } from "../icons";
import { Card } from "../ui";
import { ROLE_LABEL } from "../../shared/roles";

/** 生徒・講師の「設定」: アカウントの情報、通知（メール・LINE連携）、ログアウト */
export function UserSettingsPage() {
  const { me, logout } = useAuth();
  if (!me) return null;
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="mb-3 text-sm font-semibold text-slate-500">アカウント</h2>
        <dl className="divide-y divide-slate-100 text-sm">
          <Row label="名前" value={`${me.familyName} ${me.givenName}`.trim()} />
          <Row label="立場" value={ROLE_LABEL[me.role]} />
          <Row label="ログインコード" value={me.loginCode} />
        </dl>
        <p className="mt-3 text-xs text-slate-500">パスワードを忘れたときは、塾長にリセットを頼んでください。</p>
      </Card>

      <Card>
        <h2 className="mb-3 text-sm font-semibold text-slate-500">お知らせの受け取り</h2>
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 text-xl text-sky-600">
              <MailIcon />
            </span>
            <div className="flex-1 text-sm">
              <div className="font-semibold">メール</div>
              <p className="text-slate-500">日程の確定・変更、締め切り前の催促、授業前のリマインドが、塾に登録したメールアドレスに届きます。</p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">利用中</span>
          </div>
          <div className="flex items-start gap-3 border-t border-slate-100 pt-3">
            <span className="mt-0.5 text-xl text-emerald-600">
              <LinkIcon />
            </span>
            <div className="flex-1 text-sm">
              <div className="font-semibold">LINE連携</div>
              <p className="text-slate-500">LINEでお知らせを受け取れるようにする予定です。準備ができたら、ここから連携できます。</p>
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">準備中</span>
          </div>
        </div>
      </Card>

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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between py-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
