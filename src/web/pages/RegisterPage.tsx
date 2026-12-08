/**
 * 初回登録の画面（生年月日が未登録の生徒・講師）
 */
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiRequestError, formatLockedUntil } from "../api";
import { homePath, useAuth } from "../auth";
import { Button, Card, ErrorMessage, Field, PageShell } from "../ui";
import { formatBirthDate, parseBirthDate } from "../../shared/birthdate";

/** 初回登録（生徒・講師）: ログインコード＋ひらがなの名前で本人確認し、生年月日を登録する。次からはコード＋生年月日でログイン */
export function RegisterPage() {
  const { setMe } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [code, setCode] = useState(params.get("code") ?? "");
  const [familyNameKana, setFamilyNameKana] = useState("");
  const [givenNameKana, setGivenNameKana] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const parsed = parseBirthDate(birthDate);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!parsed) return setError("生年月日は8桁の数字で入れてください（例: 2008年4月15日 → 20080415）");
    setBusy(true);
    try {
      const user = await api.register({ code: code.trim(), familyNameKana, givenNameKana, birthDate });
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
          ログインコードと、ひらがなの名前を入力してください。登録内容と合っていれば、生年月日を登録してはじめられます。次からは、ログインコードと生年月日でログインします。
        </p>
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="ログインコード" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Field label="みょうじ（ひらがな）" value={familyNameKana} onChange={(e) => setFamilyNameKana(e.target.value)} required />
            <Field label="なまえ（ひらがな）" value={givenNameKana} onChange={(e) => setGivenNameKana(e.target.value)} required />
          </div>
          <Field
            label="生年月日（8桁の数字）"
            inputMode="numeric"
            autoComplete="bday"
            placeholder="20080415"
            maxLength={12}
            hint={parsed ? `${formatBirthDate(parsed)} で登録します` : "例: 2008年4月15日 → 20080415"}
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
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
