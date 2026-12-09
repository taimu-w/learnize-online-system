/**
 * 管理画面「外部サービス」: 無料枠のある外部サービスを、月ごとにどれだけ使ったかの目安。
 * - 通話の中継（Cloudflare TURN）: P2P でつながらなかった通話（リフレクションのルーム・自習室の会話・会議室）
 * - 特別授業のビデオ通話（Daily）
 * - 添付（画像・PDF）の置き場所（Cloudflare R2）
 * 管理者権限を持つ講師・塾長・システム管理者に見せる（2026-12-09 ユーザーの指示）
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { Card, Notice, SmallButton } from "../../ui";
import { formatDateTime } from "../../format";
import type { ExternalServicesView } from "../../../shared/external-types";
import { shiftMonth } from "../../../shared/time";

const GB = 1024 ** 3;
const fmtBytes = (b: number) => (b >= GB ? `${(b / GB).toFixed(2)}GB` : `${(b / 1024 ** 2).toFixed(1)}MB`);
const fmtMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}時間${m % 60}分` : `${m}分`);

function Meter({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
      <div className={`h-full ${pct >= 80 ? "bg-amber-500" : "bg-violet-500"}`} style={{ width: `${Math.max(pct, value > 0 ? 1 : 0)}%` }} />
    </div>
  );
}

export function ExternalPage() {
  const [month, setMonth] = useState<string | undefined>(undefined);
  const [v, setV] = useState<ExternalServicesView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.rooms
      .external(month)
      .then((x) => {
        setV(x);
        setErr(null);
      })
      .catch((e) => setErr((e as Error).message));
  }, [month]);
  useEffect(load, [load]);

  if (!v) return err ? <Notice kind="error">{err}</Notice> : <p className="text-slate-500">読み込み中…</p>;
  const turnGB = v.turn.bytes / GB;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <SmallButton variant="secondary" onClick={() => setMonth(shiftMonth(v.month, -1))}>
          ← 前の月
        </SmallButton>
        <span className="font-bold">{v.month.replace("-", "年")}月</span>
        <SmallButton variant="secondary" onClick={() => setMonth(shiftMonth(v.month, 1))}>
          次の月 →
        </SmallButton>
        <SmallButton variant="secondary" onClick={load}>
          読み直す
        </SmallButton>
      </div>
      {err && <Notice kind="error">{err}</Notice>}

      <Card>
        <h2 className="font-bold">通話の中継（Cloudflare TURN）</h2>
        <p className="mt-1 text-xs text-slate-500">
          リフレクションのルーム・自習室の会話・自習室の会議室の通話は、端末どうしで直接（P2P）つなぎます。直接つながらない回線のときだけ、中継を使います。無料枠は月 {v.turn.freeGB.toLocaleString()}GB です。
        </p>
        {!v.turn.configured && (
          <div className="mt-2">
            <Notice kind="info">中継（Cloudflare TURN）は設定されていません。直接つながらない回線の人は通話できません。設定の手順は docs/rooms-setup.md にあります。</Notice>
          </div>
        )}
        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="font-semibold">中継でやりとりした量</span>
          <span>
            {fmtBytes(v.turn.bytes)} / {v.turn.freeGB.toLocaleString()}GB（{((turnGB / v.turn.freeGB) * 100).toFixed(2)}%）
          </span>
        </div>
        <Meter value={turnGB} max={v.turn.freeGB} />
        <p className="mt-1 text-sm">中継を使った時間: {fmtMinutes(v.turn.minutes)}</p>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-1 font-medium">場所</th>
              <th className="py-1 text-right font-medium">中継を使った時間</th>
              <th className="py-1 text-right font-medium">量</th>
            </tr>
          </thead>
          <tbody>
            {v.turn.places.map((p) => (
              <tr key={p.place} className="border-b border-slate-100">
                <td className="py-1.5">{p.label}</td>
                <td className="py-1.5 text-right">{fmtMinutes(p.minutes)}</td>
                <td className="py-1.5 text-right">{fmtBytes(p.bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-500">
          各端末が「中継でつながっていた時間・量」を30秒ごとに知らせた合計です（人ごとの延べ。2人とも中継なら2人分）。正確な量は Cloudflare のダッシュボードで確かめてください。
        </p>
      </Card>

      <Card>
        <h2 className="font-bold">添付の画像・PDF（Cloudflare R2）</h2>
        <p className="mt-1 text-xs text-slate-500">質問・回答・チャットに付けた画像・PDF の置き場所です。無料枠は保存 {v.attachments.freeGB}GB です。上限と保存しておく日数は「曜日・時間・締め切り」の「添付（画像・PDF）」で変えられます。</p>
        {!v.attachments.enabled && (
          <div className="mt-2">
            <Notice kind="info">保存先（Cloudflare R2）が設定されていないため、いまは添付を使えません。手順は docs/r2-setup.md にあります。</Notice>
          </div>
        )}
        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="font-semibold">いま置いている量</span>
          <span>
            {fmtBytes(v.attachments.storedBytes)} / {v.attachments.storageLimitMB.toLocaleString()}MB（アプリの上限）
          </span>
        </div>
        <Meter value={v.attachments.storedBytes} max={v.attachments.storageLimitMB * 1024 ** 2} />
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
              <th className="py-1 font-medium">種類</th>
              <th className="py-1 text-right font-medium">ファイルの数</th>
              <th className="py-1 text-right font-medium">量</th>
            </tr>
          </thead>
          <tbody>
            {v.attachments.kinds.map((k) => (
              <tr key={k.kind} className="border-b border-slate-100">
                <td className="py-1.5">{k.label}</td>
                <td className="py-1.5 text-right">{k.files.toLocaleString()}件</td>
                <td className="py-1.5 text-right">{fmtBytes(k.bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-sm">
          {v.month.replace("-", "年")}月に置いたファイル: {v.attachments.month.files.toLocaleString()}件（{fmtBytes(v.attachments.month.bytes)}）
        </p>
        <p className="mt-1 text-xs text-slate-500">
          今月のファイルの上限: {v.attachments.monthlyFiles.toLocaleString()} / {v.attachments.monthlyFileLimit.toLocaleString()}件。保存期間を過ぎたファイルは自動で消すので、「いま置いている量」は消した分を含みません。
        </p>
      </Card>

      <Card>
        <h2 className="font-bold">特別授業のビデオ通話（Daily）</h2>
        {!v.daily.configured && (
          <div className="mt-2">
            <Notice kind="info">Daily はまだ設定されていません。特別授業のルームは「準備中」と出ます。設定の手順は docs/rooms-setup.md の「特別授業（Daily）」にあります。</Notice>
          </div>
        )}
        <div className="mt-3 flex items-center justify-between text-sm">
          <span className="font-semibold">通話の目安</span>
          <span>
            {v.daily.minutes.toLocaleString()} / {v.daily.freeMinutes.toLocaleString()} 分
          </span>
        </div>
        <Meter value={v.daily.minutes} max={v.daily.freeMinutes} />
        <p className="mt-1 text-xs text-slate-500">人数×時間の合計（ルームの画面を開いていた時間）。Daily の無料枠は月 {v.daily.freeMinutes.toLocaleString()} 分です。</p>
        {v.daily.lessons.length > 0 && (
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-1 font-medium">特別授業</th>
                <th className="py-1 text-right font-medium">延べ時間</th>
              </tr>
            </thead>
            <tbody>
              {v.daily.lessons.map((l) => (
                <tr key={l.id} className="border-b border-slate-100">
                  <td className={`py-1.5 ${l.cancelled ? "text-slate-400" : ""}`}>
                    {formatDateTime(l.startAt)} {l.title}
                    {l.cancelled && "（取消）"}
                  </td>
                  <td className="py-1.5 text-right">{l.minutes.toLocaleString()}分</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
