-- CreateEnum
CREATE TYPE "Understanding" AS ENUM ('A', 'B', 'C');

-- CreateEnum
CREATE TYPE "QuestionStatus" AS ENUM ('SUBMITTED', 'ASSIGNED', 'REVIEW', 'RETURNED', 'ANSWERED');

-- CreateEnum
CREATE TYPE "AnswerReview" AS ENUM ('PENDING', 'APPROVED', 'RETURNED');

-- AlterTable
ALTER TABLE "AppSettings" ADD COLUMN     "questionDueDays" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "StudentReflection" (
    "lessonId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "good" TEXT NOT NULL DEFAULT '',
    "bad" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentReflection_pkey" PRIMARY KEY ("lessonId")
);

-- CreateTable
CREATE TABLE "TeacherReflection" (
    "lessonId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "understanding" "Understanding",
    "comment" TEXT NOT NULL DEFAULT '',
    "handover" TEXT NOT NULL DEFAULT '',
    "report" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherReflection_pkey" PRIMARY KEY ("lessonId")
);

-- CreateTable
CREATE TABLE "Question" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "QuestionStatus" NOT NULL DEFAULT 'SUBMITTED',
    "teacherId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionAnswer" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,
    "review" "AnswerReview" NOT NULL DEFAULT 'PENDING',
    "reviewComment" TEXT NOT NULL DEFAULT '',
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "QuestionAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudentReflection_studentId_idx" ON "StudentReflection"("studentId");

-- CreateIndex
CREATE INDEX "TeacherReflection_teacherId_idx" ON "TeacherReflection"("teacherId");

-- CreateIndex
CREATE INDEX "Question_studentId_createdAt_idx" ON "Question"("studentId", "createdAt");

-- CreateIndex
CREATE INDEX "Question_teacherId_status_idx" ON "Question"("teacherId", "status");

-- CreateIndex
CREATE INDEX "Question_status_idx" ON "Question"("status");

-- CreateIndex
CREATE INDEX "QuestionAnswer_questionId_submittedAt_idx" ON "QuestionAnswer"("questionId", "submittedAt");

-- CreateIndex
CREATE INDEX "QuestionAnswer_teacherId_review_reviewedAt_idx" ON "QuestionAnswer"("teacherId", "review", "reviewedAt");

-- AddForeignKey
ALTER TABLE "StudentReflection" ADD CONSTRAINT "StudentReflection_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentReflection" ADD CONSTRAINT "StudentReflection_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherReflection" ADD CONSTRAINT "TeacherReflection_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherReflection" ADD CONSTRAINT "TeacherReflection_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionAnswer" ADD CONSTRAINT "QuestionAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionAnswer" ADD CONSTRAINT "QuestionAnswer_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
