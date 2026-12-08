-- CreateTable
CREATE TABLE "SpecialLesson" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subjectId" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "teacherId" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "cancelledAt" TIMESTAMP(3),
    "dailyRoomName" TEXT,
    "adminMinutes" INTEGER,
    "adminReason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpecialLesson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecialLessonStudent" (
    "specialLessonId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "absenceReportedAt" TIMESTAMP(3),

    CONSTRAINT "SpecialLessonStudent_pkey" PRIMARY KEY ("specialLessonId","studentId")
);

-- CreateTable
CREATE TABLE "SpecialRoomVisit" (
    "id" TEXT NOT NULL,
    "specialLessonId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "enteredAt" TIMESTAMP(3) NOT NULL,
    "leftAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpecialRoomVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SpecialLesson_startAt_idx" ON "SpecialLesson"("startAt");

-- CreateIndex
CREATE INDEX "SpecialLesson_teacherId_startAt_idx" ON "SpecialLesson"("teacherId", "startAt");

-- CreateIndex
CREATE INDEX "SpecialLessonStudent_studentId_idx" ON "SpecialLessonStudent"("studentId");

-- CreateIndex
CREATE INDEX "SpecialRoomVisit_specialLessonId_idx" ON "SpecialRoomVisit"("specialLessonId");

-- CreateIndex
CREATE INDEX "SpecialRoomVisit_enteredAt_idx" ON "SpecialRoomVisit"("enteredAt");

-- AddForeignKey
ALTER TABLE "SpecialLesson" ADD CONSTRAINT "SpecialLesson_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialLesson" ADD CONSTRAINT "SpecialLesson_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialLessonStudent" ADD CONSTRAINT "SpecialLessonStudent_specialLessonId_fkey" FOREIGN KEY ("specialLessonId") REFERENCES "SpecialLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialLessonStudent" ADD CONSTRAINT "SpecialLessonStudent_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialRoomVisit" ADD CONSTRAINT "SpecialRoomVisit_specialLessonId_fkey" FOREIGN KEY ("specialLessonId") REFERENCES "SpecialLesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialRoomVisit" ADD CONSTRAINT "SpecialRoomVisit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
