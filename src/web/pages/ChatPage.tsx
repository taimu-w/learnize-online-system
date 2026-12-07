import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { formatDateTime } from "../format";
import { Notice, SmallButton } from "../ui";
import { MathText } from "../MathText";
import { AttachmentList, AttachmentPicker } from "../Attachments";
import { UnreadBadge } from "../chat/useChatUnread";
import type { AttachmentDto } from "../../shared/attachment-types";
import { ROLE_LABEL } from "../../shared/roles";
import {
  CHAT_GROUP_NAME_MAX_LENGTH,
  CHAT_MESSAGE_MAX_LENGTH,
  type ChatMessageView,
  type ChatPerson,
  type ChatRoomSummary,
  type ChatRoomView,
} from "../../shared/chat-types";

/** 開いている会話を読み直す間隔 */
const ROOM_POLL_MS = 5_000;
/** 一覧を読み直す間隔 */
const LIST_POLL_MS = 15_000;

function usePolling(fn: () => void, ms: number) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "hidden") ref.current();
    }, ms);
    const onVisible = () => document.visibilityState === "visible" && ref.current();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms]);
}

/** 生徒・講師・塾長のチャット。basePath は /student/chat など */
export function ChatPage({ basePath }: { basePath: string }) {
  const { me } = useAuth();
  const { roomId } = useParams();
  const isAdmin = me?.role === "ADMIN";
  const [listKey, setListKey] = useState(0);
  const refreshList = () => setListKey((k) => k + 1);

  if (isAdmin) {
    // 塾長は広い画面なので、一覧と会話を横に並べる（スマホでは片方ずつ）
    return (
      <div className="grid gap-4 md:grid-cols-[20rem_1fr]">
        <div className={roomId ? "hidden md:block" : ""}>
          <RoomList basePath={basePath} activeId={roomId} reloadKey={listKey} onChanged={refreshList} />
        </div>
        <div className={roomId ? "" : "hidden md:block"}>
          {roomId ? (
            <Room key={roomId} roomId={roomId} basePath={basePath} onChanged={refreshList} />
          ) : (
            <p className="rounded-2xl bg-white p-6 text-sm text-slate-500 ring-1 ring-slate-200">左の一覧からチャットを選んでください</p>
          )}
        </div>
      </div>
    );
  }
  return roomId ? (
    <Room key={roomId} roomId={roomId} basePath={basePath} onChanged={refreshList} />
  ) : (
    <RoomList basePath={basePath} reloadKey={listKey} onChanged={refreshList} />
  );
}

// ───────── 一覧 ─────────

function RoomList({
  basePath,
  activeId,
  reloadKey,
  onChanged,
}: {
  basePath: string;
  activeId?: string;
  reloadKey: number;
  onChanged: () => void;
}) {
  const { me } = useAuth();
  const isAdmin = me?.role === "ADMIN";
  const navigate = useNavigate();
  const [rooms, setRooms] = useState<ChatRoomSummary[] | null>(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"none" | "direct" | "group">("none");

  const load = useCallback(() => {
    api.chat
      .rooms(isAdmin)
      .then((r) => {
        setRooms(r.rooms);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, [isAdmin]);
  useEffect(load, [load, reloadKey]);
  usePolling(load, LIST_POLL_MS);

  const mine = rooms?.filter((r) => r.isMember) ?? [];
  const others = rooms?.filter((r) => !r.isMember) ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-bold">チャット</h2>
        <SmallButton variant="secondary" onClick={() => setMode(mode === "direct" ? "none" : "direct")}>
          ＋ 1対1
        </SmallButton>
        {isAdmin && (
          <SmallButton variant="secondary" onClick={() => setMode(mode === "group" ? "none" : "group")}>
            ＋ グループ
          </SmallButton>
        )}
      </div>
      <Notice kind="error">{error}</Notice>
      {mode === "direct" && (
        <PersonPicker
          onCancel={() => setMode("none")}
          onPick={async (p) => {
            try {
              const r = await api.chat.openDirect(p.id);
              setMode("none");
              onChanged();
              navigate(`${basePath}/${r.roomId}`);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        />
      )}
      {mode === "group" && (
        <GroupEditor
          onCancel={() => setMode("none")}
          onSaved={(id) => {
            setMode("none");
            onChanged();
            navigate(`${basePath}/${id}`);
          }}
        />
      )}
      {!rooms ? (
        <p className="text-sm text-slate-500">読み込み中…</p>
      ) : (
        <>
          {mine.length === 0 && <p className="text-sm text-slate-500">まだチャットはありません。「＋ 1対1」から始められます。</p>}
          <RoomItems rooms={mine} basePath={basePath} activeId={activeId} />
          {isAdmin && others.length > 0 && (
            <>
              <h3 className="pt-2 text-sm font-semibold text-slate-600">ほかの人どうしのチャット（読むだけ）</h3>
              <RoomItems rooms={others} basePath={basePath} activeId={activeId} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function RoomItems({ rooms, basePath, activeId }: { rooms: ChatRoomSummary[]; basePath: string; activeId?: string }) {
  if (rooms.length === 0) return null;
  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
      {rooms.map((r) => (
        <li key={r.id}>
          <Link to={`${basePath}/${r.id}`} className={`block px-4 py-3 hover:bg-slate-50 ${r.id === activeId ? "bg-sky-50" : ""}`}>
            <div className="flex items-center gap-2">
              {r.kind === "GROUP" && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-xs font-semibold text-violet-800">グループ</span>}
              <span className={`truncate ${r.unread > 0 ? "font-bold" : "font-medium"}`}>{r.title}</span>
              <UnreadBadge count={r.unread} />
              {r.lastMessageAt && <span className="ml-auto shrink-0 text-xs text-slate-400">{formatDateTime(r.lastMessageAt)}</span>}
            </div>
            <p className="mt-0.5 truncate text-sm text-slate-500">
              {r.lastMessage
                ? r.lastMessage.deleted
                  ? "（削除されたメッセージ）"
                  : `${r.kind === "GROUP" ? `${r.lastMessage.senderName}: ` : ""}${r.lastMessage.body.replace(/\s+/g, " ")}`
                : "まだメッセージはありません"}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function usePeople() {
  const [people, setPeople] = useState<ChatPerson[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.chat
      .contacts()
      .then((r) => setPeople(r.people))
      .catch((e) => setError(e.message));
  }, []);
  return { people, error };
}

function PersonPicker({ onPick, onCancel }: { onPick: (p: ChatPerson) => void; onCancel: () => void }) {
  const { people, error } = usePeople();
  const [q, setQ] = useState("");
  const shown = (people ?? []).filter((p) => p.name.replace(/\s/g, "").includes(q.replace(/\s/g, "")));
  return (
    <div className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <div className="flex items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="名前で探す"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-base"
        />
        <SmallButton variant="secondary" onClick={onCancel}>
          閉じる
        </SmallButton>
      </div>
      <Notice kind="error">{error}</Notice>
      <ul className="max-h-72 overflow-y-auto">
        {shown.map((p) => (
          <li key={p.id}>
            <button onClick={() => onPick(p)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50">
              <RoleChip role={p.role} />
              {p.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RoleChip({ role }: { role: ChatPerson["role"] }) {
  const color = role === "ADMIN" ? "bg-amber-100 text-amber-800" : role === "TEACHER" ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800";
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${color}`}>{ROLE_LABEL[role]}</span>;
}

/** 塾長: グループを作る・直す */
function GroupEditor({
  room,
  onSaved,
  onCancel,
}: {
  room?: ChatRoomSummary;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const { me } = useAuth();
  const { people, error: loadError } = usePeople();
  const [name, setName] = useState(room?.title ?? "");
  const [selected, setSelected] = useState<Set<string>>(() => new Set(room ? room.members.map((m) => m.id) : me ? [me.id] : []));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const everyone: ChatPerson[] = me ? [{ id: me.id, name: "自分（塾長）", role: "ADMIN" }, ...(people ?? [])] : (people ?? []);
  const selectRole = (role: ChatPerson["role"]) =>
    setSelected((s) => new Set([...s, ...(people ?? []).filter((p) => p.role === role).map((p) => p.id)]));

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const input = { name, memberIds: [...selected] };
      if (room) {
        await api.chat.updateGroup(room.id, input);
        onSaved(room.id);
      } else {
        onSaved((await api.chat.createGroup(input)).roomId);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <h3 className="font-semibold">{room ? "グループを編集" : "グループを作る"}</h3>
      <input
        value={name}
        maxLength={CHAT_GROUP_NAME_MAX_LENGTH}
        onChange={(e) => setName(e.target.value)}
        placeholder="グループの名前（例: 講師の連絡）"
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
      />
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="text-slate-500">まとめて選ぶ:</span>
        <button className="text-sky-700 underline" onClick={() => selectRole("TEACHER")}>
          講師全員
        </button>
        <button className="text-sky-700 underline" onClick={() => selectRole("STUDENT")}>
          生徒全員
        </button>
        <button className="text-sky-700 underline" onClick={() => setSelected(new Set())}>
          選択を外す
        </button>
      </div>
      <Notice kind="error">{loadError}</Notice>
      <ul className="max-h-64 overflow-y-auto rounded-lg ring-1 ring-slate-100">
        {everyone.map((p) => (
          <li key={p.id}>
            <label className="flex items-center gap-2 px-3 py-1.5 hover:bg-slate-50">
              <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
              <RoleChip role={p.role} />
              {p.name}
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">
        {selected.size}人を選択中。{room ? "外した人はこのグループを読めなくなります。新しく入れた人は、前の発言も読めます。" : ""}
      </p>
      <Notice kind="error">{error}</Notice>
      <div className="flex gap-2">
        <SmallButton onClick={save} disabled={busy}>
          {room ? "保存" : "作る"}
        </SmallButton>
        <SmallButton variant="secondary" onClick={onCancel}>
          やめる
        </SmallButton>
      </div>
    </div>
  );
}

// ───────── 会話 ─────────

function Room({ roomId, basePath, onChanged }: { roomId: string; basePath: string; onChanged: () => void }) {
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
        {me?.role === "ADMIN" && isGroup && (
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

/** 今日の発言は時刻だけ、それより前は日付も出す */
function shortTime(iso: string): string {
  const full = formatDateTime(iso);
  const today = formatDateTime(new Date().toISOString()).replace(/\d{2}:\d{2}$/, "");
  return full.startsWith(today) ? full.slice(today.length) : full;
}

function BackLink({ basePath }: { basePath: string }) {
  return (
    <Link to={basePath} className="shrink-0 rounded-lg px-2 py-1 text-sm text-sky-700 hover:bg-sky-50 md:hidden">
      ← 一覧
    </Link>
  );
}

function Bubble({
  m,
  showSender,
  readLabel,
  selected,
  onSelect,
  onEdit,
  onDelete,
}: {
  m: ChatMessageView;
  showSender: boolean;
  readLabel: string;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const canAct = m.mine && !m.deleted;
  return (
    <div className={`flex flex-col ${m.mine ? "items-end" : "items-start"}`}>
      {showSender && !m.mine && <span className="mb-0.5 px-1 text-xs text-slate-500">{m.senderName}</span>}
      <div className={`flex max-w-[85%] items-end gap-1 ${m.mine ? "flex-row-reverse" : ""}`}>
        <div
          onClick={(e) => {
            if (!canAct) return;
            e.stopPropagation();
            onSelect();
          }}
          className={`rounded-2xl px-3 py-2 text-[15px] leading-relaxed ${
            m.deleted
              ? "bg-transparent text-sm italic text-slate-400 ring-1 ring-slate-300"
              : m.mine
                ? `cursor-pointer bg-sky-600 text-white ${selected ? "ring-2 ring-amber-400" : ""}`
                : "bg-white text-slate-900"
          }`}
        >
          {m.deleted ? (
            m.body || m.attachments.length > 0 ? (
              // 塾長にだけ、削除前の文と添付を見せる（Q26回答）
              <div className="not-italic text-slate-600">
                <span className="mb-1 block text-xs text-red-600">削除されたメッセージ（塾長にだけ表示）</span>
                {m.body && <MathText text={m.body} />}
                <AttachmentList items={m.attachments} />
              </div>
            ) : (
              "このメッセージは削除されました"
            )
          ) : (
            <>
              {m.body && <MathText text={m.body} />}
              <AttachmentList items={m.attachments} />
            </>
          )}
        </div>
        <div className={`shrink-0 text-[10px] leading-tight text-slate-400 ${m.mine ? "text-right" : ""}`}>
          {readLabel && m.mine && <div>{readLabel}</div>}
          {m.editedAt && !m.deleted && <div>編集済み</div>}
          <div>{shortTime(m.createdAt)}</div>
        </div>
      </div>
      {selected && canAct && (
        <div className="mt-1 flex gap-3 text-xs">
          <button className="text-sky-700 underline" onClick={onEdit}>
            編集
          </button>
          <button className="text-red-600 underline" onClick={onDelete}>
            削除
          </button>
        </div>
      )}
    </div>
  );
}
