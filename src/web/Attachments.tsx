/**
 * 添付（画像・PDF）の部品: 選ぶ欄（AttachmentPicker）と、一覧の表示（AttachmentList）。
 * 添付が未設定（R2 が無い）なら欄を出さない
 */
import { useEffect, useRef, useState } from "react";
import { ATTACHMENT_ACCEPT, type AttachmentConfig, type AttachmentDto } from "../shared/attachment-types";
import { PaperclipIcon } from "./icons";

const MB = 1024 * 1024;
export const formatSize = (n: number) => (n >= MB ? `${(n / MB).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

let configCache: Promise<AttachmentConfig> | null = null;
/** 添付の設定（保存先があるか、上限）。画面を開くたびに取りに行かないよう覚えておく */
export function useAttachmentConfig(): AttachmentConfig | null {
  const [cfg, setCfg] = useState<AttachmentConfig | null>(null);
  useEffect(() => {
    configCache ??= fetch("/api/attachments/config", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : { enabled: false }));
    configCache.then(setCfg).catch(() => setCfg(null));
  }, []);
  return cfg;
}

/** ファイルを1つ送る（選んだらすぐ送り、返った id を質問・回答に付ける） */
async function uploadFile(file: File): Promise<AttachmentDto> {
  const fd = new FormData();
  fd.append("file", file, file.name);
  const res = await fetch("/api/attachments", { method: "POST", body: fd, credentials: "same-origin" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message ?? "ファイルを送れませんでした");
  return data as AttachmentDto;
}

/** 添付を選ぶ欄。value は付けるファイル（送り済み） */
export function AttachmentPicker({ value, onChange }: { value: AttachmentDto[]; onChange: (v: AttachmentDto[]) => void }) {
  const cfg = useAttachmentConfig();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!cfg?.enabled) return null;

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr("");
    const list = [...files];
    if (value.length + list.length > cfg.maxFiles) {
      setErr(`添付は${cfg.maxFiles}つまでです`);
      return;
    }
    const tooBig = list.find((f) => f.size > cfg.maxFileMB * MB);
    if (tooBig) {
      setErr(`「${tooBig.name}」は大きすぎます（1つ${cfg.maxFileMB}MBまで）`);
      return;
    }
    setBusy(true);
    const added: AttachmentDto[] = [];
    try {
      for (const f of list) added.push(await uploadFile(f));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      onChange([...value, ...added]);
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className={`cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold ring-1 ring-slate-300 ${busy || value.length >= cfg.maxFiles ? "pointer-events-none opacity-50" : "bg-white text-slate-700 hover:bg-slate-50"}`}>
          {busy ? "送っています…" : "画像・PDFを付ける"}
          <input ref={input} type="file" accept={ATTACHMENT_ACCEPT} multiple className="hidden" onChange={(e) => pick(e.target.files)} />
        </label>
        <span className="text-xs text-slate-500">
          {cfg.maxFiles}つまで・1つ{cfg.maxFileMB}MBまで。{cfg.retentionDays}日後に消えます
        </span>
      </div>
      {value.length > 0 && (
        <ul className="space-y-1 text-sm">
          {value.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1">
              <span className="truncate">{a.fileName}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                {formatSize(a.size)}
                <button type="button" className="text-red-700 underline" onClick={() => onChange(value.filter((x) => x.id !== a.id))}>
                  外す
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
    </div>
  );
}

/** 付いている添付を見せる（画像は小さく表示、PDF はリンク） */
export function AttachmentList({ items }: { items: AttachmentDto[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap items-start gap-2">
      {items.map((a) =>
        a.expired ? (
          <span key={a.id} className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-500">
            {a.fileName}（保存期間が過ぎたため削除しました）
          </span>
        ) : a.contentType.startsWith("image/") ? (
          <a key={a.id} href={a.url} target="_blank" rel="noreferrer" title={a.fileName}>
            <img src={a.url} alt={a.fileName} loading="lazy" className="h-24 max-w-[10rem] rounded border border-slate-200 object-cover" />
          </a>
        ) : (
          <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-1 text-xs text-sky-800 underline">
            <PaperclipIcon className="shrink-0" />
            {a.fileName}（{formatSize(a.size)}）
          </a>
        ),
      )}
    </div>
  );
}
