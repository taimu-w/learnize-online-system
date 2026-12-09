/**
 * チャットの1つの発言（吹き出し）と、会話の上の「戻る」。
 * 自分の発言は右、ほかの人は左。自分の発言を選ぶと編集・削除のボタンが出る
 */
import { Link } from "react-router-dom";
import { formatDateTime } from "../format";
import { MathText } from "../MathText";
import { AttachmentList } from "../Attachments";
import type { ChatMessageView } from "../../shared/chat-types";

/** 今日の発言は時刻だけ、それより前は日付も出す */
function shortTime(iso: string): string {
  const full = formatDateTime(iso);
  const today = formatDateTime(new Date().toISOString()).replace(/\d{2}:\d{2}$/, "");
  return full.startsWith(today) ? full.slice(today.length) : full;
}

/** スマホで会話から一覧に戻る */
export function BackLink({ basePath }: { basePath: string }) {
  return (
    <Link to={basePath} className="shrink-0 rounded-lg px-2 py-1 text-sm text-sky-700 hover:bg-sky-50 md:hidden">
      ← 一覧
    </Link>
  );
}

export function Bubble({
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
              // 管理者にだけ、削除前の文と添付を見せる
              <div className="not-italic text-slate-600">
                <span className="mb-1 block text-xs text-red-600">削除されたメッセージ（管理者にだけ表示）</span>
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
