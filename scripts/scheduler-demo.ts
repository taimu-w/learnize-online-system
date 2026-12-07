/**
 * 自動調整をダミーデータ（講師3人・生徒10人・数学/英語、架空の名前）で動かし、結果を表で出す。
 * データベースは使わない。 npm run scheduler:demo [-- 乱数の種]
 * 結果は docs/scheduler-demo.md にも書き出す。
 */
import { writeFileSync } from "node:fs";
import { autoSchedule, checkHardRules, type SchedulerInput, type SchedulerStudent, type SchedulerTeacher } from "../src/scheduler/index.js";

const DAYS = ["月", "火", "水", "木", "金", "土"];
const TIMES = ["17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00"];
const SUBJECT = { math: "数学", english: "英語" } as Record<string, string>;
const seed = Number(process.argv[2] ?? 7);

let s = seed;
const rand = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const chance = (p: number) => rand() < p;

const slots = DAYS.flatMap((_, d) => TIMES.map((_, i) => ({ id: `${d}-${i}`, dateKey: `${d}`, order: i })));
const block = (d: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, k) => `${d}-${from + k}`);

// 講師: まとまった時間でシフトを出す想定
const teachers: SchedulerTeacher[] = [
  { id: "101", blocks: [[0, 0, 5], [2, 2, 8], [4, 0, 4]], pref: ["2-4", "2-5", "2-6"] },
  { id: "102", blocks: [[1, 0, 8], [3, 0, 6], [5, 0, 4]], pref: ["1-0", "1-1", "1-2", "1-3"] },
  { id: "103", blocks: [[0, 3, 8], [2, 0, 4], [4, 3, 8], [5, 2, 8]], pref: [] as string[] },
].map((t) => ({
  id: t.id,
  slots: t.blocks.flatMap(([d, a, b]) => block(d!, a!, b!)).map((slotId) => ({
    slotId,
    preferred: t.pref.includes(slotId),
    studentFilter: "ALL" as const,
    studentIds: [],
  })),
}));
// 講師103 は 土曜は生徒08 のみ
for (const ts of teachers[2]!.slots) if (ts.slotId.startsWith("5-")) Object.assign(ts, { studentFilter: "ONLY", studentIds: ["08"] });

// 生徒: 担当（数学・英語）と希望回数
const plan: [string, string[], string[], number, number][] = [
  // id, 数学の担当, 英語の担当, 数学の回数, 英語の回数
  ["01", ["101"], ["102"], 2, 1],
  ["02", ["101", "103"], ["102"], 1, 1],
  ["03", ["103"], [], 3, 0],
  ["04", ["101"], ["102", "103"], 1, 2],
  ["05", ["103"], ["102"], 1, 1],
  ["06", ["101"], ["102"], 2, 0],
  ["07", ["103"], ["103"], 1, 1],
  ["08", ["101", "103"], ["102"], 2, 2],
  ["09", ["101"], [], 1, 0],
  ["10", ["103"], ["102"], 1, 1],
];
const students: SchedulerStudent[] = plan.map(([id, m, e, cm, ce]) => ({
  id,
  availableSlotIds: slots.filter(() => chance(0.3)).map((x) => x.id),
  requests: [
    ...(m.length ? [{ subjectId: "math", count: cm, teacherIds: m }] : []),
    ...(e.length ? [{ subjectId: "english", count: ce, teacherIds: e }] : []),
  ],
}));

const input: SchedulerInput = { slots, teachers, students, maxParallel: 2, maxWeeklyPerSubject: 3 };
const started = Date.now();
const result = await autoSchedule(input);
const ms = Date.now() - started;

const out: string[] = [];
out.push(`# 自動調整のデモ（ダミーデータ、乱数の種 ${seed}）`, "");
out.push("`npm run scheduler:demo` で作り直せます。講師 101〜103、生徒 01〜10 は架空です。", "");
out.push("## 結果（マスの中: 生徒ID 教科 / 講師ID。〇=講師が出した枠、◎=講師の希望）", "");
out.push(`| 時間 | ${DAYS.join(" | ")} |`, `| --- | ${DAYS.map(() => "---").join(" | ")} |`);
for (let i = 0; i < TIMES.length; i++) {
  const cells = DAYS.map((_, d) => {
    const id = `${d}-${i}`;
    const ls = result.lessons.filter((l) => l.slotId === id);
    const offered = teachers
      .map((t) => {
        const ts = t.slots.find((x) => x.slotId === id);
        return ts ? `${t.id}${ts.preferred ? "◎" : "〇"}` : "";
      })
      .filter(Boolean);
    const lessonText = ls.map((l) => `**${l.studentId} ${SUBJECT[l.subjectId]}/${l.teacherId}**`).join("<br>");
    return [lessonText, offered.length ? `<sub>${offered.join(" ")}</sub>` : ""].filter(Boolean).join("<br>");
  });
  out.push(`| ${TIMES[i]} | ${cells.join(" | ")} |`);
}
out.push("", "## 生徒ごと", "", "| 生徒 | 行ける枠の数 | 数学（希望→結果） | 英語（希望→結果） |", "| --- | --- | --- | --- |");
for (const st of students) {
  const cell = (subj: string) => {
    const req = st.requests.find((r) => r.subjectId === subj);
    if (!req) return "受講なし";
    const n = result.lessons.filter((l) => l.studentId === st.id && l.subjectId === subj).length;
    return `${req.count}回 → ${n}回${req.count > 0 && n === 0 ? " ⚠ 1回も取れない" : ""}`;
  };
  out.push(`| ${st.id} | ${st.availableSlotIds.length} | ${cell("math")} | ${cell("english")} |`);
}
const sc = result.scores;
out.push(
  "",
  "## 優先順ごとの値",
  "",
  `1. 1回目が取れた（生徒×教科）: ${sc.firstLessons}`,
  `2. 授業の合計: ${sc.totalLessons}`,
  `3. 講師の授業の間の空き枠: ${sc.teacherGaps}`,
  `4. 講師の希望に入った授業: ${sc.preferredLessons}`,
  `5. 講師の出勤日数の合計: ${sc.teacherDays}`,
  `6. 講師のコマ数の差（最大−最小）: ${sc.loadSpread}`,
  `7. 2部屋になった枠: ${sc.overlaps}`,
  "",
  `必ず守るルールの違反: ${checkHardRules(input, result.lessons).length} 件 / 計算時間: ${ms} ミリ秒`,
  "",
);
const text = out.join("\n");
writeFileSync("docs/scheduler-demo.md", text);
console.log(text);
