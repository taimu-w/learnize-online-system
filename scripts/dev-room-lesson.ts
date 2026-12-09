/**
 * 開発用: ルームを試すため、今から少し後に始まる確定の授業を1つ作る（生徒201・講師11・数学）。
 * 使い方: npx tsx scripts/dev-room-lesson.ts [何分後に始まるか（初期値 2）]
 */
import "dotenv/config";
import { createDb } from "../src/server/db.js";

const db = createDb(process.env.DATABASE_URL!);
const minutes = Number(process.argv[2] ?? 2);
const student = await db.user.findUniqueOrThrow({ where: { loginCode: "201" } });
const teacher = await db.user.findUniqueOrThrow({ where: { loginCode: "11" } });
const subject = await db.subject.findUniqueOrThrow({ where: { name: "数学" } });
const startAt = new Date(Math.ceil((Date.now() + minutes * 60_000) / 60_000) * 60_000);
const lesson = await db.lesson.create({
  data: { startAt, endAt: new Date(startAt.getTime() + 30 * 60_000), studentId: student.id, teacherId: teacher.id, subjectId: subject.id, status: "CONFIRMED", kind: "MANUAL" },
});
console.log(`授業を作りました: ${lesson.id}（${startAt.toISOString()} 開始）`);
console.log(`ルーム: /room/${lesson.id}`);
await db.$disconnect();
