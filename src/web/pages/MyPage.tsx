import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../api";
import { Button, Card, Field, Notice, SmallButton } from "../ui";
import { formatBirthDate } from "../../shared/birthdate";
import type { MyProfile } from "../../shared/profile-types";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-slate-100 py-2.5 text-sm last:border-0">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className="text-right font-medium">{children || <span className="text-slate-400">未登録</span>}</dd>
    </div>
  );
}

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });

/**
 * 生徒・講師のマイページ。登録されている情報の確認と、メールアドレスの変更（確認コードで届くことを確かめる）。
 * メールアドレス以外は塾長が変える。
 */
export function MyPage() {
  const [p, setP] = useState<MyProfile | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(() => {
    api.myPage
      .profile()
      .then(setP)
      .catch((e) => setMsg({ text: (e as Error).message, err: true }));
  }, []);
  useEffect(load, [load]);
  // 「送り直す」を押せるようになるまでの表示のため
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ text, err: false });
      load();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
      load();
    } finally {
      setBusy(false);
    }
  }

  const start = (email: string) =>
    run(async () => {
      const r = await api.myPage.startEmailChange(email);
      setEditing(false);
      setCode("");
      return `${r.email} に確認コードを送りました。届いたメールに書かれた6桁のコードを入れてください（迷惑メールのフォルダも確かめてください）。`;
    });

  if (!p) return msg ? <Notice kind="error">{msg.text}</Notice> : <p className="text-center text-slate-500">読み込み中…</p>;

  const pending = p.pendingEmail;
  const canResend = pending ? now >= new Date(pending.resendAvailableAt).getTime() : false;

  return (
    <div className="space-y-4">
      {msg && <Notice kind={msg.err ? "error" : "info"}>{msg.text}</Notice>}

      <Card>
        <h2 className="mb-2 font-bold">登録されている情報</h2>
        <dl>
          <Row label="ログインコード">
            <span className="font-mono">{p.loginCode}</span>
          </Row>
          <Row label="名前">{`${p.familyName} ${p.givenName}`.trim()}</Row>
          <Row label="ふりがな">{`${p.familyNameKana} ${p.givenNameKana}`.trim()}</Row>
          <Row label="生年月日">{formatBirthDate(p.birthDate)}</Row>
          {p.student && (
            <>
              <Row label="学校">{p.student.school}</Row>
              <Row label="学年">{p.student.grade}</Row>
              <Row label="文理選択">{p.student.track}</Row>
            </>
          )}
        </dl>
        <p className="mt-3 text-xs text-slate-500">メールアドレス以外の内容が違うときは、塾長に連絡してください。</p>
      </Card>

      <Card>
        <h2 className="mb-2 font-bold">メールアドレス</h2>
        <p className="mb-1 text-xs text-slate-500">授業の確定や提出のお知らせが届くアドレスです。</p>
        <p className="mb-4 break-all text-base font-medium">{p.email || <span className="text-amber-600">未登録</span>}</p>

        {pending ? (
          <form
            className="space-y-3 rounded-lg bg-sky-50 p-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void run(async () => {
                const r = await api.myPage.verifyEmail(code);
                setCode("");
                return `メールアドレスを ${r.email} に変更しました。`;
              });
            }}
          >
            <p className="text-sm">
              <span className="break-all font-semibold">{pending.email}</span> に確認コードを送りました。
              <br />
              {fmtTime(pending.expiresAt)}まで有効です。確認が済むまで、メールアドレスは変わりません。
            </p>
            <Field
              label="確認コード（6桁）"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
            <Button type="submit" disabled={busy}>
              確認して変更する
            </Button>
            <div className="flex flex-wrap gap-2">
              <SmallButton type="button" variant="secondary" disabled={busy || !canResend} onClick={() => start(pending.email)}>
                {canResend ? "コードを送り直す" : "コードを送り直す（1分後から）"}
              </SmallButton>
              <SmallButton
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.myPage.cancelEmailChange();
                    return "メールアドレスの変更をやめました。";
                  })
                }
              >
                変更をやめる
              </SmallButton>
            </div>
          </form>
        ) : editing ? (
          <form
            className="space-y-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void start(newEmail);
            }}
          >
            <Field
              label="新しいメールアドレス"
              type="email"
              autoComplete="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              hint="このアドレスに確認コードを送ります。コードを入れると変更が終わります。"
              required
            />
            <Button type="submit" disabled={busy}>
              確認コードを送る
            </Button>
            <SmallButton type="button" variant="secondary" onClick={() => setEditing(false)}>
              やめる
            </SmallButton>
          </form>
        ) : (
          <SmallButton
            variant="secondary"
            onClick={() => {
              setNewEmail("");
              setEditing(true);
              setMsg(null);
            }}
          >
            メールアドレスを変更する
          </SmallButton>
        )}
      </Card>
    </div>
  );
}
