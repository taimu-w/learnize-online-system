import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function Card({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">{children}</div>;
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

export function Notice({ kind = "info", children }: { kind?: "info" | "error"; children: ReactNode }) {
  if (!children) return null;
  const color = kind === "error" ? "bg-red-50 text-red-700" : "bg-sky-50 text-sky-800";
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
