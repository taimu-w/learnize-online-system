/**
 * マイページ: 登録されている情報の表示と変更、メールアドレスの変更（確認コード）
 */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../api";
import { Button, Card, Field, Notice, SmallButton } from "../ui";
import { formatBirthDate } from "../../shared/birthdate";
import { GRADE_ORDER } from "../../shared/grade";
import { STUDENT_FIELD_MAX, type MyProfile, type StudentFields } from "../../shared/profile-types";
import { fullName } from "../../shared/names";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-slate-100 py-2.5 text-sm last:border-0">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 whitespace-pre-line break-words text-right font-medium">{children || <span className="text-slate-400">未登録</span>}</dd>
    </div>
  );
}

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });

const inputCls =
  "mt-1 w-full rounded-lg border border-slate-300 px-3 py-3 text-base focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200";

function Labeled({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

/** 選択肢に今の値が無いとき（管理者が別の書き方で入れたなど）は、今の値も選べるように足す */
const withCurrent = (options: readonly string[], current: string) => (current && !options.includes(current) ? [...options, current] : options);

/** 自分の情報を変えるフォーム。生年月日（生徒・講師）と、生徒だけの項目 */
function ProfileForm({ p, onSaved, onCancel }: { p: MyProfile; onSaved: (msg: string) => void; onCancel: () => void }) {
  const [birth, setBirth] = useState((p.birthDate ?? "").replace(/-/g, ""));
  const [f, setF] = useState<StudentFields | null>(p.student);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof StudentFields) => (e: { target: { value: string } }) => setF((v) => (v ? { ...v, [k]: e.target.value } : v));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.myPage.saveProfile({ birthDate: birth, ...(f ? { student: f } : {}) });
      const changedBirth = birth !== (p.birthDate ?? "").replace(/-/g, "");
      onSaved(changedBirth ? "保存しました。次のログインから、新しい生年月日を使ってください。" : "保存しました。");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const text = (k: keyof StudentFields, label: string, placeholder?: string) => (
    <Labeled label={label}>
      <input className={inputCls} value={f![k]} onChange={set(k)} maxLength={STUDENT_FIELD_MAX[k]} placeholder={placeholder} />
    </Labeled>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      <Labeled label="生年月日（8桁の数字）" hint="ログインに使います。変えると、次のログインから新しい生年月日になります。">
        <input
          className={inputCls}
          inputMode="numeric"
          autoComplete="bday"
          placeholder="20080415"
          maxLength={12}
          value={birth}
          onChange={(e) => setBirth(e.target.value)}
          required
        />
      </Labeled>
      {f && (
        <>
          {text("school", "学校")}
          <Labeled label="学年">
            <select className={inputCls} value={f.grade} onChange={set("grade")}>
              <option value="">選んでください</option>
              {withCurrent(GRADE_ORDER, f.grade).map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Labeled>
          <Labeled label="文理選択">
            <select className={inputCls} value={f.track} onChange={set("track")}>
              <option value="">未定・なし</option>
              {withCurrent(["文系", "理系"], f.track).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Labeled>
          {text("firstChoiceSchool", "第1志望校", "例: 〇〇大学 〇〇学部")}
          {text("secondChoiceSchool", "第2志望校")}
          {text("club", "部活", "例: サッカー部")}
          <Labeled label="目標">
            <textarea className={inputCls} rows={4} value={f.goal} onChange={set("goal")} maxLength={STUDENT_FIELD_MAX.goal} />
          </Labeled>
        </>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" disabled={busy}>
        保存する
      </Button>
      <SmallButton type="button" variant="secondary" onClick={onCancel}>
        やめる
      </SmallButton>
    </form>
  );
}

/**
 * 生徒・講師のマイページ。登録されている情報の確認と変更（生年月日、生徒は学校・学年・文理・志望校・部活・目標）、
 * メールアドレスの変更（確認コードで届くことを確かめる）。コード・名前・ふりがなは管理者が変える。
 */
export function MyPage() {
  const [p, setP] = useState<MyProfile | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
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
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold">登録されている情報</h2>
          {!editingProfile && (
            <SmallButton
              variant="secondary"
              onClick={() => {
                setMsg(null);
                setEditingProfile(true);
              }}
            >
              変更する
            </SmallButton>
          )}
        </div>
        <dl>
          <Row label="ログインコード">
            <span className="font-mono">{p.loginCode}</span>
          </Row>
          <Row label="名前">{fullName(p)}</Row>
          <Row label="ふりがな">{`${p.familyNameKana} ${p.givenNameKana}`.trim()}</Row>
          {!editingProfile && (
            <>
              <Row label="生年月日">{formatBirthDate(p.birthDate)}</Row>
              {p.student && (
                <>
                  <Row label="学校">{p.student.school}</Row>
                  <Row label="学年">{p.student.grade}</Row>
                  <Row label="文理選択">{p.student.track}</Row>
                  <Row label="第1志望校">{p.student.firstChoiceSchool}</Row>
                  <Row label="第2志望校">{p.student.secondChoiceSchool}</Row>
                  <Row label="部活">{p.student.club}</Row>
                  <Row label="目標">{p.student.goal}</Row>
                </>
              )}
            </>
          )}
        </dl>
        {editingProfile ? (
          <div className="mt-4">
            <ProfileForm
              p={p}
              onSaved={(text) => {
                setEditingProfile(false);
                setMsg({ text, err: false });
                load();
              }}
              onCancel={() => setEditingProfile(false)}
            />
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">ログインコード・名前・ふりがなが違うときは、管理者に連絡してください。</p>
        )}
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
