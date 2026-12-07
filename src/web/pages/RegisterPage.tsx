import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiRequestError, formatLockedUntil } from "../api";
import { homePath, useAuth } from "../auth";
import { Button, Card, ErrorMessage, Field, PageShell } from "../ui";

/** 初回登録: ログインコード＋ひらがなの名前で本人確認し、パスワードを決める */
export function RegisterPage() {
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [code, setCode] = useState(params.get("code") ?? "");
  const [familyNameKana, setFamilyNameKana] = useState("");
  const [givenNameKana, setGivenNameKana] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length === 0) return setError("パスワードを入力してください");
    if (password !== password2) return setError("パスワードが一致しません");
    setBusy(true);
    try {
      const user = await api.register({ code: code.trim(), familyNameKana, givenNameKana, password });
      setMe(user);
      navigate(homePath(user.role), { replace: true });
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.body.error === "LOCKED") {
          setError(`続けて間違えたため、${formatLockedUntil(err.body.lockedUntil)}まで登録できません。`);
        } else if (err.body.error === "INVALID_CREDENTIALS") {
          setError("ログインコードか、ひらがなの名前が登録内容と違います。");
        } else {
          setError(err.body.message);
        }
      } else {
        setError("登録できませんでした");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell title="初回登録">
      <Card>
        <p className="mb-4 text-sm text-slate-600">
          ログインコードと、ひらがなの名前を入力してください。登録内容と合っていれば、パスワードを決められます。
        </p>
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="ログインコード" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Field label="みょうじ（ひらがな）" value={familyNameKana} onChange={(e) => setFamilyNameKana(e.target.value)} required />
            <Field label="なまえ（ひらがな）" value={givenNameKana} onChange={(e) => setGivenNameKana(e.target.value)} required />
          </div>
          <Field
            label="パスワード"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <Field
            label="パスワード（確認）"
            type="password"
            autoComplete="new-password"
            value={password2}
            onChange={(e) => setPassword2(e.target.value)}
            required
          />
          <ErrorMessage>{error}</ErrorMessage>
          <Button type="submit" disabled={busy}>
            登録してはじめる
          </Button>
        </form>
      </Card>
      <p className="mt-6 text-center text-sm">
        <Link to="/login" className="text-sky-700 underline">
          ログイン画面にもどる
        </Link>
      </p>
    </PageShell>
  );
}
