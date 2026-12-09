/**
 * メールアドレスの登録（初回ログインの最初の画面）。
 * メールアドレスがまだ無い生徒・講師は、ほかの画面の前にここへ案内される（MeResponse.needsEmail）。
 * 入れたアドレスに6桁の確認コードを送り、コードが合えば登録する（マイページの変更と同じしくみ）
 */
import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api } from "../api";
import { homePath, useAuth } from "../auth";
import { Button, Card, ErrorMessage, Field, Notice, PageShell, SmallButton } from "../ui";

export function EmailSetupPage() {
  const { me, loading, setMe, logout } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 「送り直す」を押せるようになるまでの表示のため
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  const canResend = now - sentAt >= 60_000;
  // 画面を開き直したとき（コードのメールを見に行って戻ったときなど）は、送ったコードの確認を続けられるようにする
  const needsEmail = !!me?.needsEmail;
  useEffect(() => {
    if (!needsEmail) return;
    api.myPage
      .profile()
      .then((p) => {
        if (!p.pendingEmail) return;
        setSentTo((cur) => cur ?? p.pendingEmail!.email);
        setSentAt((cur) => cur || Date.parse(p.pendingEmail!.resendAvailableAt) - 60_000);
      })
      .catch(() => undefined);
  }, [needsEmail]);

  if (loading) return null;
  if (!me) return <Navigate to="/login" replace />;
  if (!me.needsEmail) return <Navigate to={homePath(me.role)} replace />;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const send = (to: string) =>
    run(async () => {
      const r = await api.myPage.startEmailChange(to);
      setSentTo(r.email);
      setSentAt(Date.now());
      setCode("");
      setInfo(`${r.email} に確認コードを送りました。届いたメールに書かれた6桁のコードを入れてください（迷惑メールのフォルダも確かめてください）。`);
    });

  const onSend = (e: FormEvent) => {
    e.preventDefault();
    void send(email);
  };

  const onVerify = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.myPage.verifyEmail(code);
      const fresh = await api.me();
      setMe(fresh);
      navigate(homePath(fresh.role), { replace: true });
    });
  };

  return (
    <PageShell title="メールアドレスの登録">
      <Card>
        <p className="mb-4 text-sm text-slate-600">
          授業の確定や提出のお知らせを受け取るメールアドレスを登録してください。入れたアドレスに確認コードを送ります。登録が済むと、はじめられます。
        </p>
        {info && (
          <div className="mb-4">
            <Notice kind="info">{info}</Notice>
          </div>
        )}
        {!sentTo ? (
          <form onSubmit={onSend} className="space-y-4">
            <Field label="メールアドレス" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <ErrorMessage>{error}</ErrorMessage>
            <Button type="submit" disabled={busy}>
              {busy ? "送信中…" : "確認コードを送る"}
            </Button>
          </form>
        ) : (
          <form onSubmit={onVerify} className="space-y-4">
            <p className="text-sm">
              送り先: <span className="break-all font-semibold">{sentTo}</span>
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
            <ErrorMessage>{error}</ErrorMessage>
            <Button type="submit" disabled={busy}>
              登録してはじめる
            </Button>
            <div className="flex flex-wrap gap-2">
              <SmallButton type="button" variant="secondary" disabled={busy || !canResend} onClick={() => send(sentTo)}>
                {canResend ? "コードを送り直す" : "コードを送り直す（1分後から）"}
              </SmallButton>
              <SmallButton
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.myPage.cancelEmailChange();
                    setSentTo(null);
                  })
                }
              >
                アドレスを入れ直す
              </SmallButton>
            </div>
          </form>
        )}
      </Card>
      <p className="mt-6 text-center text-sm">
        <button type="button" className="text-sky-700 underline" onClick={() => void logout()}>
          ログアウト
        </button>
      </p>
    </PageShell>
  );
}
