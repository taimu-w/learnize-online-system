/**
 * 管理者: 設定（曜日・時間帯・締め切り・催促の時刻・通知・添付の上限など）
 */
import { useEffect, useState } from "react";
import type { AttachmentUsage } from "../../../shared/attachment-types";
import { api } from "../../api";
import { Card, Notice, SmallButton, TextInput } from "../../ui";
import type { AdminUserRow, SettingsDto } from "../../../shared/admin-types";
import { dayOffsetLabel, slotTimesOfDay, WEEKDAY_LABELS } from "../../../shared/time";

type OffsetKey = {
  [K in keyof SettingsDto]: K extends `${string}DayOffset` ? K : never;
}[keyof SettingsDto];
type TimeKey = "teacherDeadlineTime" | "studentOpenTime" | "studentDeadlineTime" | "teacherReminderTime" | "studentReminderTime" | "noSubmissionNoticeTime";

const SCHEDULE_ROWS: { label: string; offset: OffsetKey; time: TimeKey; note?: string }[] = [
  { label: "講師の提出の締め切り", offset: "teacherDeadlineDayOffset", time: "teacherDeadlineTime" },
  { label: "講師への催促（未提出の人のみ）", offset: "teacherReminderDayOffset", time: "teacherReminderTime" },
  { label: "生徒の提出の開始", offset: "studentOpenDayOffset", time: "studentOpenTime" },
  { label: "生徒への催促（未提出の人のみ）", offset: "studentReminderDayOffset", time: "studentReminderTime" },
  { label: "生徒の提出の締め切り", offset: "studentDeadlineDayOffset", time: "studentDeadlineTime" },
  {
    label: "未提出だった生徒への連絡",
    offset: "noSubmissionNoticeDayOffset",
    time: "noSubmissionNoticeTime",
    note: "「リフレクションしたい日があれば連絡してください」",
  },
];
const OFFSETS = [-7, -6, -5, -4, -3, -2, -1, 0];
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function SettingsPage() {
  const [s, setS] = useState<SettingsDto | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [admins, setAdmins] = useState<AdminUserRow[]>([]);

  useEffect(() => {
    api.admin.settings().then(setS).catch((e) => setMsg({ text: e.message, err: true }));
    api.admin
      .users()
      .then((us) => setAdmins(us.filter((u) => u.role === "TEACHER" && u.isAdmin)))
      .catch(() => undefined);
  }, []);
  if (!s) return msg ? <Notice kind="error">{msg.text}</Notice> : null;

  const update = <K extends keyof SettingsDto>(k: K, v: SettingsDto[K]) => setS({ ...s, [k]: v });
  const slots = slotTimesOfDay(s);

  async function save() {
    setBusy(true);
    try {
      setS(await api.admin.saveSettings(s!));
      setMsg({ text: "保存しました", err: false });
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <h3 className="mb-3 font-bold">授業の曜日と時間帯</h3>
        <div className="mb-4 flex flex-wrap gap-3 text-sm">
          {WEEKDAY_ORDER.map((wd) => (
            <label key={wd} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={s.lessonWeekdays.includes(wd)}
                onChange={(e) =>
                  update("lessonWeekdays", e.target.checked ? [...s.lessonWeekdays, wd] : s.lessonWeekdays.filter((d) => d !== wd))
                }
              />
              {WEEKDAY_LABELS[wd]}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <TextInput type="time" value={s.dayStartTime} onChange={(e) => update("dayStartTime", e.target.value)} />
          〜
          <TextInput type="time" value={s.dayEndTime} onChange={(e) => update("dayEndTime", e.target.value)} />
          <span className="ml-4">1枠</span>
          <TextInput
            type="number"
            min={10}
            step={5}
            className="w-20"
            value={s.slotMinutes}
            onChange={(e) => update("slotMinutes", Number(e.target.value))}
          />
          分
        </div>
        <p className="mt-2 text-xs text-slate-500">
          1日 {slots.length} 枠: {slots.join("、")}
        </p>
      </Card>

      <Card>
        <h3 className="mb-1 font-bold">提出の締め切りと通知の時刻</h3>
        <p className="mb-3 text-xs text-slate-500">「その週」は、授業を組む対象の週です（月曜始まり）。</p>
        <table className="w-full text-sm">
          <tbody>
            {SCHEDULE_ROWS.map((r) => (
              <tr key={r.label} className="border-b border-slate-100 last:border-0">
                <td className="py-2">
                  {r.label}
                  {r.note && <div className="text-xs text-slate-400">{r.note}</div>}
                </td>
                <td className="py-2">
                  <select
                    className="rounded-md border border-slate-300 px-2 py-1.5"
                    value={s[r.offset]}
                    onChange={(e) => update(r.offset, Number(e.target.value))}
                  >
                    {OFFSETS.map((o) => (
                      <option key={o} value={o}>
                        {dayOffsetLabel(o)}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-2">
                  <TextInput type="time" value={s[r.time]} onChange={(e) => update(r.time, e.target.value)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card>
        <h3 className="mb-3 font-bold">授業前のリマインドと塾長への通知</h3>
        <div className="space-y-3 text-sm">
          <label className="flex flex-wrap items-center gap-2">
            授業当日の朝のリマインド
            <TextInput type="time" value={s.morningReminderTime} onChange={(e) => update("morningReminderTime", e.target.value)} />
          </label>
          <label className="flex flex-wrap items-center gap-2">
            授業の
            <TextInput
              type="number"
              min={5}
              max={180}
              step={5}
              className="w-20"
              value={s.lessonReminderMinutesBefore}
              onChange={(e) => update("lessonReminderMinutesBefore", Number(e.target.value))}
            />
            分前にもリマインド
          </label>
          <label className="block">
            <span className="mb-1 block">塾長（管理者のトップ）</span>
            <select
              className="w-80 rounded-lg border border-slate-300 bg-white px-3 py-2"
              value={s.headAdminId ?? ""}
              onChange={(e) => update("headAdminId", e.target.value || null)}
            >
              <option value="">未設定（塾長への通知は送りません）</option>
              {admins.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.loginCode} {a.familyName} {a.givenName}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-slate-500">
              管理者権限のある講師から選びます。確定後の変更・追加などの「塾長への通知」は、この講師のメールアドレスに送ります。
              {(() => {
                const head = admins.find((a) => a.id === s.headAdminId);
                if (!head) return null;
                return head.email ? `（宛先: ${head.email}）` : "（この講師のメールアドレスが未登録のため送れません）";
              })()}
            </span>
          </label>
        </div>
      </Card>

      <Card>
        <h3 className="mb-3 font-bold">自動調整</h3>
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <label className="flex items-center gap-2">
            同じ時間に組めるリフレクション（部屋数）
            <TextInput type="number" min={1} max={10} className="w-16" value={s.maxParallelLessons} onChange={(e) => update("maxParallelLessons", Number(e.target.value))} />
          </label>
          <label className="flex items-center gap-2">
            希望回数の上限（教科ごと・週）
            <TextInput type="number" min={1} max={7} className="w-16" value={s.maxWeeklyPerSubject} onChange={(e) => update("maxWeeklyPerSubject", Number(e.target.value))} />
          </label>
        </div>
      </Card>

      <Card>
        <h3 className="mb-3 font-bold">質問</h3>
        <label className="flex flex-wrap items-center gap-2 text-sm">
          回答の期限の目安: 質問から
          <TextInput type="number" min={1} max={30} className="w-16" value={s.questionDueDays} onChange={(e) => update("questionDueDays", Number(e.target.value))} />
          日（過ぎても承認されていない質問は「質問」タブで目立たせます）
        </label>
      </Card>

      <Card>
        <h3 className="mb-3 font-bold">チャット</h3>
        <div className="space-y-3 text-sm">
          <label className="flex flex-wrap items-center gap-2">
            既読が付かないまま
            <TextInput type="number" min={1} max={168} className="w-16" value={s.chatUnreadEmailHours} onChange={(e) => update("chatUnreadEmailHours", Number(e.target.value))} />
            時間たったら、メールで知らせる
          </label>
          <label className="flex flex-wrap items-center gap-2">
            既読が付かないまま
            <TextInput type="number" min={1} max={168} className="w-16" value={s.chatUnreadLineHours} onChange={(e) => update("chatUnreadLineHours", Number(e.target.value))} />
            時間たったら、LINE で知らせる（LINE と連携していない人にはメール）
          </label>
          <p className="text-xs text-slate-500">チャットごとに、読んでいない間に1回ずつ送ります。チャットを開くと、また次の新しいメッセージから数えます。</p>
        </div>
      </Card>

      <AttachmentSettings s={s} update={update} />

      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}
      <SmallButton onClick={save} disabled={busy}>
        設定を保存
      </SmallButton>
    </div>
  );
}

/** 添付（画像・PDF）の上限。Cloudflare R2 の無料枠（保存10GB）に収める */
function AttachmentSettings({ s, update }: { s: SettingsDto; update: <K extends keyof SettingsDto>(k: K, v: SettingsDto[K]) => void }) {
  const [usage, setUsage] = useState<AttachmentUsage | null>(null);
  useEffect(() => {
    api.admin.attachmentUsage().then(setUsage).catch(() => setUsage(null));
  }, []);
  const usedMB = usage ? usage.storedBytes / (1024 * 1024) : 0;
  return (
    <Card>
      <h3 className="mb-3 font-bold">添付（画像・PDF）</h3>
      {usage && !usage.enabled && (
        <p className="mb-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
          保存先（Cloudflare R2）が設定されていないため、いまは添付を使えません。手順は docs/r2-setup.md
        </p>
      )}
      <div className="space-y-3 text-sm">
        <label className="flex flex-wrap items-center gap-2">
          1ファイルの上限
          <TextInput type="number" min={1} max={20} className="w-16" value={s.attachmentMaxFileMB} onChange={(e) => update("attachmentMaxFileMB", Number(e.target.value))} />
          MB（20MBまで）
        </label>
        <label className="flex flex-wrap items-center gap-2">
          保存しておける合計の上限
          <TextInput type="number" min={100} max={9000} step={100} className="w-24" value={s.attachmentStorageLimitMB} onChange={(e) => update("attachmentStorageLimitMB", Number(e.target.value))} />
          MB（9,000MBまで。無料枠は10GB）
        </label>
        <label className="flex flex-wrap items-center gap-2">
          保存しておく日数
          <TextInput type="number" min={1} max={14} className="w-16" value={s.attachmentRetentionDays} onChange={(e) => update("attachmentRetentionDays", Number(e.target.value))} />
          日（14日まで。過ぎたら自動で消します）
        </label>
        {usage && (
          <p className="text-slate-600">
            いまの使用量: {usedMB.toFixed(1)}MB ／ {usage.storageLimitMB.toLocaleString()}MB、今月のファイル {usage.monthlyFiles.toLocaleString()} ／ {usage.monthlyFileLimit.toLocaleString()}件
          </p>
        )}
        <p className="text-xs text-slate-500">
          上限に達すると、新しい添付は付けられなくなります（古い添付が消えると、また付けられます）。上限と使用量は、質問・回答・チャットの添付を合わせて数えます。1回の質問・回答・チャットの発言に付けられるのは5つまでです。
        </p>
      </div>
    </Card>
  );
}

