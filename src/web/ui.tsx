/**
 * 画面で共通の小さな部品（カード・入力欄・ボタン・お知らせ）
 */
import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6">{children}</div>;
}

export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input
        {...props}
        className="w-full rounded-lg border border-slate-300 px-3 py-3 text-base focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200"
      />
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Button({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`w-full rounded-lg bg-sky-600 px-4 py-3 text-base font-semibold text-white hover:bg-sky-700 disabled:opacity-50 ${className}`}
    />
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {children}
    </p>
  );
}

export function PageShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto min-h-screen max-w-md px-4 py-8">
      <h1 className="mb-6 text-center text-xl font-bold">{title}</h1>
      {children}
    </div>
  );
}

export function SmallButton({ className = "", variant = "primary", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" }) {
  const color =
    variant === "danger"
      ? "bg-red-600 text-white hover:bg-red-700"
      : variant === "secondary"
        ? "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
        : "bg-sky-600 text-white hover:bg-sky-700";
  return <button {...props} className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${color} ${className}`} />;
}

export function Notice({ kind = "info", children }: { kind?: "info" | "error" | "success"; children: ReactNode }) {
  if (!children) return null;
  const color = kind === "error" ? "bg-red-50 text-red-700" : kind === "success" ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" : "bg-sky-50 text-sky-800";
  return <p role={kind === "error" ? "alert" : "status"} className={`whitespace-pre-line rounded-lg px-3 py-2 text-sm ${color}`}>{children}</p>;
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200 ${props.className ?? ""}`}
    />
  );
}

/**
 * 前の画面から渡された「〜しました」のお知らせ（navigate の state.flash）を1回だけ出す。
 * 再読み込みで同じお知らせが出ないように、受け取ったら state を消す。
 */
export function useFlash(): string | null {
  const location = useLocation();
  const navigate = useNavigate();
  const incoming = (location.state as { flash?: string } | null)?.flash ?? null;
  const [flash] = useState(incoming);
  useEffect(() => {
    if (incoming) navigate(location.pathname + location.search, { replace: true, state: null });
  }, [incoming, location.pathname, location.search, navigate]);
  return flash;
}
