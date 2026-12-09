/**
 * チャットの会話（1つの部屋）: メッセージの一覧（前の分も読める）、送信・編集・削除、添付、グループの編集（管理者）
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { Notice, SmallButton } from "../ui";
import { MathText } from "../MathText";
import { AttachmentPicker } from "../Attachments";
import { usePolling } from "../usePolling";
import type { AttachmentDto } from "../../shared/attachment-types";
import { CHAT_MESSAGE_MAX_LENGTH, type ChatMessageView, type ChatRoomView } from "../../shared/chat-types";
import { GroupEditor } from "./GroupEditor";
import { BackLink, Bubble } from "./MessageBubble";

/** 開いている会話を読み直す間隔 */
const ROOM_POLL_MS = 5_000;

export function ChatRoom({ roomId, basePath, onChanged }: { roomId: string; basePath: string; onChanged: () => void }) {
  const { me } = useAuth();
  const navigate = useNavigate();
  const [view, setView] = useState<ChatRoomView | null>(null);
  /** 「前のメッセージ」で読み込んだ分 */
  const [older, setOlder] = useState<ChatMessageView[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<AttachmentDto[]>([]);
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<ChatMessageView | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editGroup, setEditGroup] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const load = useCallback(() => {
    api.chat
      .room(roomId)
      .then((v) => {
        setView(v);
        setError("");
        window.dispatchEvent(new Event("chat:read"));
      })
      .catch((e) => setError(e.message));
  }, [roomId]);
  useEffect(load, [load]);
  usePolling(load, ROOM_POLL_MS);

  const latestIds = new Set(view?.messages.map((m) => m.id));
  const messages = [...older.filter((m) => !latestIds.has(m.id)), ...(view?.messages ?? [])];
  const hasMore = olderHasMore ?? view?.hasMore ?? false;

  // 一番下を見ているときだけ、新しい発言に合わせて下へ送る
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, view]);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const loadOlder = async () => {
    const first = messages[0];
    if (!first) return;
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const v = await api.chat.room(roomId, first.id);
      setOlder((o) => [...v.messages, ...o]);
      setOlderHasMore(v.hasMore);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight;
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const canSend = !!text.trim() || (!editing && files.length > 0) || (!!editing && editing.attachments.length > 0);
  const send = async () => {
    if (!canSend || sending) return;
    setSending(true);
    try {
      if (editing) {
        await api.chat.edit(editing.id, text);
        setOlder((o) => o.map((m) => (m.id === editing.id ? { ...m, body: text.trim(), editedAt: new Date().toISOString() } : m)));
        setEditing(null);
      } else {
        await api.chat.post(roomId, text, files.map((f) => f.id));
        stickToBottom.current = true;
      }
      setText("");
      setFiles([]);
      load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const remove = async (m: ChatMessageView) => {
    if (!confirm("このメッセージを削除しますか？\n相手の画面からも消えます。")) return;
    try {
      await api.chat.remove(m.id);
      setOlder((o) => o.map((x) => (x.id === m.id ? { ...x, body: "", attachments: [], deleted: true } : x)));
      setSelectedId(null);
      load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const deleteGroup = async () => {
    if (!view || !confirm(`グループ「${view.room.title}」を削除しますか？\nこれまでのメッセージもすべて消え、元に戻せません。`)) return;
    try {
      await api.chat.deleteGroup(roomId);
      onChanged();
      navigate(basePath);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!view) {
    return (
      <div className="space-y-3">
        <BackLink basePath={basePath} />
        {error ? <Notice kind="error">{error}</Notice> : <p className="text-sm text-slate-500">読み込み中…</p>}
      </div>
    );
  }
  const { room } = view;
  const isGroup = room.kind === "GROUP";
  const others = room.members.filter((m) => m.id !== me?.id).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <BackLink basePath={basePath} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold">{room.title}</h2>
          {isGroup && <p className="truncate text-xs text-slate-500">{room.members.map((m) => m.name).join("、")}</p>}
        </div>
        {me?.isAdmin && basePath.startsWith("/admin") && isGroup && (
          <div className="flex shrink-0 gap-1">
            <SmallButton variant="secondary" onClick={() => setEditGroup(!editGroup)}>
              編集
            </SmallButton>
            <SmallButton variant="danger" onClick={deleteGroup}>
              削除
            </SmallButton>
          </div>
        )}
      </div>
      {editGroup && (
        <GroupEditor
          room={room}
          onCancel={() => setEditGroup(false)}
          onSaved={() => {
            setEditGroup(false);
            load();
            onChanged();
          }}
        />
      )}
      {!view.canPost && (
        <Notice>このチャットには参加していないため、書き込めません（読んでも既読になりません）</Notice>
      )}
      <Notice kind="error">{error}</Notice>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="h-[60vh] space-y-3 overflow-y-auto rounded-2xl bg-slate-100 p-3"
        onClick={() => setSelectedId(null)}
      >
        {hasMore && (
          <div className="text-center">
            <button onClick={loadOlder} className="text-sm text-sky-700 underline">
              前のメッセージを読み込む
            </button>
          </div>
        )}
        {messages.length === 0 && <p className="py-8 text-center text-sm text-slate-500">まだメッセージはありません</p>}
        {messages.map((m) => (
          <Bubble
            key={m.id}
            m={m}
            showSender={isGroup || !room.isMember}
            readLabel={isGroup ? (m.readCount > 0 ? `既読 ${m.readCount}` : "") : m.readCount > 0 ? "既読" : ""}
            selected={selectedId === m.id}
            onSelect={() => setSelectedId(selectedId === m.id ? null : m.id)}
            onEdit={() => {
              setEditing(m);
              setText(m.body);
              setSelectedId(null);
            }}
            onDelete={() => remove(m)}
          />
        ))}
      </div>

      {view.canPost && (
        <div className="space-y-2">
          {editing && (
            <div className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-800">
              メッセージを編集しています
              <button
                className="underline"
                onClick={() => {
                  setEditing(null);
                  setText("");
                }}
              >
                やめる
              </button>
            </div>
          )}
          {text.includes("$") && (
            <div className="rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-slate-200">
              <span className="mr-2 text-xs text-slate-400">プレビュー</span>
              <MathText text={text} />
            </div>
          )}
          <div className="flex items-end gap-2">
            <textarea
              value={text}
              maxLength={CHAT_MESSAGE_MAX_LENGTH}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={Math.min(6, Math.max(2, text.split("\n").length))}
              placeholder={others > 0 ? "メッセージを入力" : "相手がいないため送っても届きません"}
              className="flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-200"
            />
            <SmallButton onClick={send} disabled={sending || !canSend} className="py-3">
              {editing ? "保存" : "送信"}
            </SmallButton>
          </div>
          {!editing && <AttachmentPicker value={files} onChange={setFiles} />}
          <p className="text-xs text-slate-400">数式は $x^2$ のように $ で囲みます（$$ で囲むと1行で大きく表示）。PCでは Ctrl+Enter でも送れます。</p>
        </div>
      )}
    </div>
  );
}
