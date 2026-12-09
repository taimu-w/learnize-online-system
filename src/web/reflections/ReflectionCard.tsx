/**
 * 振り返りの画面の、1つの授業のカード（見る・書く）
 */
import { useState, type ReactNode } from "react";
import { formatDateTime } from "../format";
import { Card, SmallButton } from "../ui";
import { MathText } from "../MathText";
import type { ReflectionItem } from "../../shared/reflection-types";
import type { Role } from "../../shared/roles";
import { StudentForm, TeacherForm } from "./ReflectionForms";

/** 1つの授業の振り返り（生徒・講師の記入、延長時間）。書ける人には「書く」ボタン */
export function ReflectionCard({ item, role, onSaved }: { item: ReflectionItem; role: Role; onSaved: (i: ReflectionItem) => void }) {
  const [editing, setEditing] = useState(false);
  const canWrite = item.canWriteStudent || item.canWriteTeacher;
  const sr = item.student;
  const tr = item.teacher;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="font-bold">{formatDateTime(item.startAt)}</span>
          <span className="ml-2 text-sm">{item.subjectName}</span>
        </div>
        {role !== "STUDENT" && (
          <div className="text-xs text-slate-500">
            生徒 {item.studentName} ／ 講師 {item.teacherName}
          </div>
        )}
      </div>

      {editing && item.canWriteStudent ? (
        <StudentForm item={item} onDone={(i) => (setEditing(false), i && onSaved(i))} />
      ) : editing && item.canWriteTeacher ? (
        <TeacherForm item={item} onDone={(i) => (setEditing(false), i && onSaved(i))} />
      ) : (
        <div className="space-y-3 text-sm">
          <Section title={role === "STUDENT" ? "あなたの振り返り" : "生徒の振り返り"}>
            {sr && (sr.good || sr.bad) ? (
              <>
                <Item label="できたところ" text={sr.good} />
                <Item label="できなかったところ" text={sr.bad} />
              </>
            ) : (
              <Empty />
            )}
          </Section>
          <Section title={role === "STUDENT" ? "講師から" : `講師の振り返り${tr?.teacherName ? `（${tr.teacherName}）` : ""}`}>
            {item.extension && item.extension.minutes > 0 && (
              <div>
                <span className="text-xs text-slate-500">延長時間</span>{" "}
                <span className="font-bold text-amber-700">{item.extension.minutes}分</span>
                {item.extension.source === "ROOM" && <span className="ml-1 text-xs text-slate-500">（ルームの記録から）</span>}
              </div>
            )}
            {tr ? (
              <>
                {tr.understanding && (
                  <div>
                    <span className="text-xs text-slate-500">理解度</span>{" "}
                    <span className="rounded bg-sky-100 px-2 py-0.5 font-bold text-sky-800">{tr.understanding}</span>
                  </div>
                )}
                <Item label="生徒へのコメント" text={tr.comment} />
                {tr.handover !== null && <Item label="次回引き継ぎ" text={tr.handover} />}
                {tr.report !== null && <Item label="授業報告" text={tr.report} />}
              </>
            ) : (
              !(item.extension && item.extension.minutes > 0) && <Empty />
            )}
          </Section>
          {canWrite && (
            <SmallButton variant="secondary" onClick={() => setEditing(true)}>
              {(item.canWriteStudent ? sr : tr) ? "振り返りを直す" : "振り返りを書く"}
            </SmallButton>
          )}
        </div>
      )}
    </Card>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <div className="mb-1 text-xs font-semibold text-slate-600">{title}</div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Item({ label, text }: { label: string; text: string }) {
  if (!text) return null;
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <MathText text={text} />
    </div>
  );
}

/** 未記入の欄 */
const Empty = () => <p className="text-xs text-slate-400">未記入</p>;
