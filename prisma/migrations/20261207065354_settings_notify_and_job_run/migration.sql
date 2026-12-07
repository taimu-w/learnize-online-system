-- AlterTable
ALTER TABLE "AppSettings" ADD COLUMN     "adminEmail" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "lessonReminderMinutesBefore" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "morningReminderTime" TEXT NOT NULL DEFAULT '08:00';

-- CreateTable
CREATE TABLE "JobRun" (
    "key" TEXT NOT NULL,
    "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "summary" TEXT,

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("key")
);
