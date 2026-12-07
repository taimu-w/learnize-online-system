-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'TEACHER', 'ADMIN');

-- CreateEnum
CREATE TYPE "WeekStatus" AS ENUM ('OPEN', 'AUTO_SCHEDULED', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "SlotPreference" AS ENUM ('AVAILABLE', 'PREFERRED');

-- CreateEnum
CREATE TYPE "StudentFilter" AS ENUM ('ALL', 'ONLY', 'EXCEPT');

-- CreateEnum
CREATE TYPE "LessonKind" AS ENUM ('REFLECTION', 'SPECIAL', 'MANUAL');

-- CreateEnum
CREATE TYPE "LessonStatus" AS ENUM ('TENTATIVE', 'CONFIRMED', 'ABSENT', 'CANCELLED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "loginCode" TEXT NOT NULL,
    "passwordHash" TEXT,
    "registeredAt" TIMESTAMP(3),
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "familyName" TEXT NOT NULL DEFAULT '',
    "givenName" TEXT NOT NULL DEFAULT '',
    "familyNameKana" TEXT NOT NULL DEFAULT '',
    "givenNameKana" TEXT NOT NULL DEFAULT '',
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentProfile" (
    "userId" TEXT NOT NULL,
    "track" TEXT NOT NULL DEFAULT '',
    "school" TEXT NOT NULL DEFAULT '',
    "grade" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "StudentProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subject" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "autoSchedule" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Subject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assignment" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "lessonWeekdays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[],
    "dayStartTime" TEXT NOT NULL DEFAULT '17:00',
    "dayEndTime" TEXT NOT NULL DEFAULT '21:30',
    "slotMinutes" INTEGER NOT NULL DEFAULT 30,
    "teacherDeadlineDayOffset" INTEGER NOT NULL DEFAULT -2,
    "teacherDeadlineTime" TEXT NOT NULL DEFAULT '15:00',
    "studentOpenDayOffset" INTEGER NOT NULL DEFAULT -2,
    "studentOpenTime" TEXT NOT NULL DEFAULT '16:00',
    "studentDeadlineDayOffset" INTEGER NOT NULL DEFAULT -1,
    "studentDeadlineTime" TEXT NOT NULL DEFAULT '22:00',
    "teacherReminderDayOffset" INTEGER NOT NULL DEFAULT -2,
    "teacherReminderTime" TEXT NOT NULL DEFAULT '10:00',
    "studentReminderDayOffset" INTEGER NOT NULL DEFAULT -1,
    "studentReminderTime" TEXT NOT NULL DEFAULT '15:00',
    "noSubmissionNoticeDayOffset" INTEGER NOT NULL DEFAULT 0,
    "noSubmissionNoticeTime" TEXT NOT NULL DEFAULT '07:00',
    "maxParallelLessons" INTEGER NOT NULL DEFAULT 2,
    "maxWeeklyPerSubject" INTEGER NOT NULL DEFAULT 3,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Week" (
    "id" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "status" "WeekStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Week_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherSubmission" (
    "id" TEXT NOT NULL,
    "weekId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "messageToAdmin" TEXT NOT NULL DEFAULT '',
    "submittedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherSlot" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,
    "preference" "SlotPreference" NOT NULL,
    "studentFilter" "StudentFilter" NOT NULL DEFAULT 'ALL',

    CONSTRAINT "TeacherSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherSlotStudent" (
    "slotId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,

    CONSTRAINT "TeacherSlotStudent_pkey" PRIMARY KEY ("slotId","studentId")
);

-- CreateTable
CREATE TABLE "TeacherMessage" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "body" TEXT NOT NULL,

    CONSTRAINT "TeacherMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherMessageTarget" (
    "messageId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,

    CONSTRAINT "TeacherMessageTarget_pkey" PRIMARY KEY ("messageId","studentId")
);

-- CreateTable
CREATE TABLE "StudentSubmission" (
    "id" TEXT NOT NULL,
    "weekId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "isOff" BOOLEAN NOT NULL DEFAULT false,
    "messageToAdmin" TEXT NOT NULL DEFAULT '',
    "submittedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentSlot" (
    "submissionId" TEXT NOT NULL,
    "startAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentSlot_pkey" PRIMARY KEY ("submissionId","startAt")
);

-- CreateTable
CREATE TABLE "StudentSubjectRequest" (
    "submissionId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "StudentSubjectRequest_pkey" PRIMARY KEY ("submissionId","subjectId")
);

-- CreateTable
CREATE TABLE "WeekOff" (
    "weekId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "WeekOff_pkey" PRIMARY KEY ("weekId","userId")
);

-- CreateTable
CREATE TABLE "Lesson" (
    "id" TEXT NOT NULL,
    "weekId" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "kind" "LessonKind" NOT NULL DEFAULT 'REFLECTION',
    "status" "LessonStatus" NOT NULL DEFAULT 'TENTATIVE',
    "absenceReportedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lesson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationLog" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "userId" TEXT,
    "toEmail" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "error" TEXT,

    CONSTRAINT "NotificationLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_loginCode_key" ON "User"("loginCode");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Subject_name_key" ON "Subject"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_studentId_subjectId_teacherId_key" ON "Assignment"("studentId", "subjectId", "teacherId");

-- CreateIndex
CREATE UNIQUE INDEX "Week_startDate_key" ON "Week"("startDate");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherSubmission_weekId_teacherId_key" ON "TeacherSubmission"("weekId", "teacherId");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherSlot_submissionId_startAt_key" ON "TeacherSlot"("submissionId", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "StudentSubmission_weekId_studentId_key" ON "StudentSubmission"("weekId", "studentId");

-- CreateIndex
CREATE INDEX "Lesson_startAt_idx" ON "Lesson"("startAt");

-- CreateIndex
CREATE INDEX "Lesson_studentId_startAt_idx" ON "Lesson"("studentId", "startAt");

-- CreateIndex
CREATE INDEX "Lesson_teacherId_startAt_idx" ON "Lesson"("teacherId", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationLog_dedupeKey_key" ON "NotificationLog"("dedupeKey");

-- AddForeignKey
ALTER TABLE "StudentProfile" ADD CONSTRAINT "StudentProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherSubmission" ADD CONSTRAINT "TeacherSubmission_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "Week"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherSubmission" ADD CONSTRAINT "TeacherSubmission_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherSlot" ADD CONSTRAINT "TeacherSlot_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "TeacherSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherSlotStudent" ADD CONSTRAINT "TeacherSlotStudent_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "TeacherSlot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherSlotStudent" ADD CONSTRAINT "TeacherSlotStudent_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherMessage" ADD CONSTRAINT "TeacherMessage_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "TeacherSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherMessageTarget" ADD CONSTRAINT "TeacherMessageTarget_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "TeacherMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherMessageTarget" ADD CONSTRAINT "TeacherMessageTarget_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentSubmission" ADD CONSTRAINT "StudentSubmission_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "Week"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentSubmission" ADD CONSTRAINT "StudentSubmission_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentSlot" ADD CONSTRAINT "StudentSlot_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "StudentSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentSubjectRequest" ADD CONSTRAINT "StudentSubjectRequest_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "StudentSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentSubjectRequest" ADD CONSTRAINT "StudentSubjectRequest_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeekOff" ADD CONSTRAINT "WeekOff_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "Week"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeekOff" ADD CONSTRAINT "WeekOff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_weekId_fkey" FOREIGN KEY ("weekId") REFERENCES "Week"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationLog" ADD CONSTRAINT "NotificationLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
