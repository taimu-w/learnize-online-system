-- AlterTable
ALTER TABLE "AppSettings" ADD COLUMN     "lineFriendUrl" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "NotificationLog" ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'EMAIL',
ADD COLUMN     "toLineUserId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lineLinkedAt" TIMESTAMP(3),
ADD COLUMN     "lineUserId" TEXT;

-- CreateTable
CREATE TABLE "LineLinkCode" (
    "code" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LineLinkCode_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "LessonAttendance" (
    "lessonId" TEXT NOT NULL,
    "actualEndAt" TIMESTAMP(3),
    "teacherEnteredAt" TIMESTAMP(3),
    "adminMinutes" INTEGER,
    "adminReason" TEXT NOT NULL DEFAULT '',
    "adminUpdatedAt" TIMESTAMP(3),

    CONSTRAINT "LessonAttendance_pkey" PRIMARY KEY ("lessonId")
);

-- CreateIndex
CREATE UNIQUE INDEX "LineLinkCode_userId_key" ON "LineLinkCode"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "User_lineUserId_key" ON "User"("lineUserId");

-- AddForeignKey
ALTER TABLE "LineLinkCode" ADD CONSTRAINT "LineLinkCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonAttendance" ADD CONSTRAINT "LessonAttendance_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

