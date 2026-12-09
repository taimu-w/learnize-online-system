/**
 * 開発用: 1週分のダミーの提出（担当講師・講師のシフト・生徒の予定）を入れる。
 * 先に npm run db:seed で生徒201〜210・講師11〜13を作っておく。
 *   npm run db:seed-week               … 対象の週（月曜はその週、火〜日は次の週）
 *   npm run db:seed-week -- 2026-12-14 … 週を指定
 * その週の提出・授業は作り直す。本番では使わない。
 */
import "dotenv/config";
import { loadEnv } from "../src/server/env.js";
import { createDb } from "../src/server/db.js";
import { getOrCreateWeek } from "../src/server/admin/weeks.js";
import { getSettings } from "../src/server/admin/settings.js";
import { defaultTargetWeek, slotsOfWeek } from "../src/shared/time.js";

const env = loadEnv();
if (env.NODE_ENV === "production") throw new Error("本番では使えません");
const db = createDb(env.DATABASE_URL);
const weekStart = process.argv[2] ?? defaultTargetWeek(new Date());

const user = async (code: string) => db.user.findUniqueOrThrow({ where: { loginCode: code } });
const math = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
const eng = await db.subject.findUniqueOrThrow({ where: { name: "英語" } });
const settings = await getSettings(db);
const slots = slotsOfWeek(weekStart, settings);
const days = [...new Set(slots.map((s) => s.dateKey))];
const slotAt = (d: number, i: number) => slots.filter((s) => s.dateKey === days[d])[i]?.startAt;

// 担当（scripts/scheduler-demo.ts と同じ組み合わせ）: 生徒, 数学の講師, 英語の講師, 数学の回数, 英語の回数
const plan: [string, string[], string[], number, number][] = [
  ["201", ["11"], ["12"], 2, 1],
  ["202", ["11", "13"], ["12"], 1, 1],
  ["203", ["13"], [], 3, 0],
  ["204", ["11"], ["12", "13"], 1, 2],
  ["205", ["13"], ["12"], 1, 1],
  ["206", ["11"], ["12"], 2, 0],
  ["207", ["13"], ["13"], 1, 1],
  ["208", ["11", "13"], ["12"], 2, 2],
  ["209", ["11"], [], 1, 0],
  ["210", ["13"], ["12"], 1, 1],
];
const teacherBlocks: Record<string, { blocks: [number, number, number][]; pref: [number, number][] }> = {
  "11": { blocks: [[0, 0, 5], [2, 2, 8], [4, 0, 4]], pref: [[2, 4], [2, 5], [2, 6]] },
  "12": { blocks: [[1, 0, 8], [3, 0, 6], [5, 0, 4]], pref: [[1, 0], [1, 1], [1, 2], [1, 3]] },
  "13": { blocks: [[0, 3, 8], [2, 0, 4], [4, 3, 8], [5, 2, 8]], pref: [] },
};

let seed = 7;
const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

const week = await getOrCreateWeek(db, weekStart);
await db.$transaction([
  db.teacherSubmission.deleteMany({ where: { weekId: week.id } }),
  db.studentSubmission.deleteMany({ where: { weekId: week.id } }),
  db.lesson.deleteMany({ where: { weekId: week.id } }),
  db.week.update({ where: { id: week.id }, data: { status: "OPEN" } }),
]);

for (const [code, m, e] of plan) {
  const s = await user(code);
  await db.assignment.deleteMany({ where: { studentId: s.id } });
  for (const [subject, ts] of [[math, m], [eng, e]] as const)
    for (const t of ts) await db.assignment.create({ data: { studentId: s.id, subjectId: subject.id, teacherId: (await user(t)).id } });
}

const s208 = await user("208");
for (const [code, { blocks, pref }] of Object.entries(teacherBlocks)) {
  const t = await user(code);
  const list = blocks.flatMap(([d, a, b]) => Array.from({ length: b - a + 1 }, (_, k) => [d, a + k] as const));
  await db.teacherSubmission.create({
    data: {
      weekId: week.id,
      teacherId: t.id,
      submittedAt: new Date(),
      messageToAdmin: code === "12" ? "木曜は20:00までにしてください" : "",
      slots: {
        create: list
          .filter(([d, i]) => slotAt(d, i))
          .map(([d, i]) => ({
            startAt: slotAt(d, i)!,
            preference: pref.some(([pd, pi]) => pd === d && pi === i) ? ("PREFERRED" as const) : ("AVAILABLE" as const),
            // 講師13 の土曜は生徒208のみ
            ...(code === "13" && d === 5 ? { studentFilter: "ONLY" as const, students: { create: [{ studentId: s208.id }] } } : {}),
          })),
      },
    },
  });
}

for (const [code, , , cm, ce] of plan) {
  const s = await user(code);
  const mine = slots.filter(() => rand() < 0.3);
  await db.studentSubmission.create({
    data: {
      weekId: week.id,
      studentId: s.id,
      submittedAt: new Date(),
      messageToAdmin: code === "203" ? "数学を多めにお願いします" : "",
      slots: { create: mine.map((x) => ({ startAt: x.startAt })) },
      requests: { create: [{ subjectId: math.id, count: cm }, { subjectId: eng.id, count: ce }] },
    },
  });
}
console.log(`${weekStart} の週に、講師3人・生徒10人のダミーの提出を入れました`);
await db.$disconnect();
