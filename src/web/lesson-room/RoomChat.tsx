/**
 * ルームのチャット（保存しない。ルームが閉じると消える）。数式は $…$ で書ける。
 * スマホでは下から出るシート、PC では右の列
 */
import { useEffect, useRef, useState } from "react";
import { MathText } from "../MathText";
import type { RoomChatMessage } from "../../shared/realtime-types";
import { ROLE_LABEL } from "../../shared/roles";
import { jstHHMM } from "../../shared/time";

export function RoomChat({ messages, onSend, onClose }: { messages: RoomChatMessage[]; onSend: (body: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);
  const send = () => {
    const b = text.trim();
    if (!b) return;
    onSend(b);
    setText("");
  };
  return (
    <section className="fixed inset-x-0 bottom-16 z-20 flex h-[55dvh] flex-col rounded-t-2xl bg-white text-slate-900 shadow-2xl lg:static lg:h-auto lg:w-80 lg:rounded-xl" aria-label="ルームのチャット">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <span className="text-sm font-bold">ルームのチャット</span>
        <button type="button" onClick={onClose} className="text-sm text-slate-500">
          閉じる
        </button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-2 text-sm">
        {messages.length === 0 && <p className="text-xs text-slate-400">チャットはまだありません。数式は $x^2$ のように書けます。ルームが閉じると消えます。</p>}
        {messages.map((m) => (
          <div key={m.id}>
            <div className="text-[11px] text-slate-500">
              {ROLE_LABEL[m.role]} {m.name}　{jstHHMM(m.at)}
            </div>
            <div className="rounded-lg bg-slate-100 px-2 py-1">
              <MathText text={m.body} />
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="flex gap-1 border-t border-slate-200 p-2">
        <textarea
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="メッセージ（Shift+Enter で改行）"
          className="min-h-9 flex-1 resize-none rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
        />
        <button type="button" onClick={send} className="rounded-lg bg-sky-600 px-3 text-sm font-semibold text-white">
          送信
        </button>
      </div>
    </section>
  );
}
