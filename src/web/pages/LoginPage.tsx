/**
 * ログインの画面（生徒・講師はログインコードと生年月日、管理者はパスワード）
 */
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, ApiRequestError, formatLockedUntil } from "../api";
import { homePath, useAuth } from "../auth";
import { Button, Card, ErrorMessage, Field, PageShell } from "../ui";
import { roleFromLoginCode } from "../../shared/roles";

/**
 * ログイン画面（全員共通）。コードの桁数で役割を判別し、
 * 生徒（2桁）・講師（3桁）は生年月日、管理アカウント（4桁）はパスワードを入れる。
 * 生徒・講師で生年月日がまだ登録されていなければ、初回登録の画面に案内する。
 */
export function LoginPage() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (me) return <Navigate to={homePath(me.role)} replace />;
  const isAdmin = roleFromLoginCode(code.trim()) === "ADMIN";

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const c = code.trim();
      const user = await api.login(isAdmin ? { code: c, password: secret } : { code: c, birthDate: secret });
      setMe(user);
      navigate(homePath(user.role), { replace: true });
    } catch (err) {
      if (err instanceof ApiRequestError && err.body.error === "NEEDS_REGISTRATION") {
        navigate(`/register?code=${encodeURIComponent(code.trim())}`);
        return;
      }
      if (err instanceof ApiRequestError && err.body.error === "LOCKED") {
        setError(`続けて間違えたため、${formatLockedUntil(err.body.lockedUntil)}までログインできません。`);
      } else {
        setError(err instanceof Error ? err.message : "ログインできませんでした");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell title="ログイン">
      <Card>
        <form onSubmit={onSubmit} className="space-y-4">
          <Field
            label="ログインコード"
            inputMode="numeric"
            autoComplete="username"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
          {isAdmin ? (
            <Field
              key="password"
              label="パスワード"
              type="password"
              autoComplete="current-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          ) : (
            <Field
              key="birthdate"
              label="生年月日（8桁の数字）"
              inputMode="numeric"
              autoComplete="bday"
              placeholder="20080415"
              hint="例: 2008年4月15日 → 20080415"
              maxLength={12}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              required
            />
          )}
          <ErrorMessage>{error}</ErrorMessage>
          <Button type="submit" disabled={busy}>
            ログイン
          </Button>
        </form>
      </Card>
      <p className="mt-6 text-center text-sm">
        はじめての方は{" "}
        <Link to="/register" className="font-semibold text-sky-700 underline">
          初回登録
        </Link>
      </p>
    </PageShell>
  );
}
