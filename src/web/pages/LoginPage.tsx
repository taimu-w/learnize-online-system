import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, ApiRequestError, formatLockedUntil } from "../api";
import { homePath, useAuth } from "../auth";
import { Button, Card, ErrorMessage, Field, PageShell } from "../ui";

export function LoginPage() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (me) return <Navigate to={homePath(me.role)} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await api.login(code.trim(), password);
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
          <Field
            label="パスワード"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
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
