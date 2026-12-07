-- CreateTable
CREATE TABLE "SpaceSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "roomOpenMinutesBefore" INTEGER NOT NULL DEFAULT 5,
    "roomCloseMinutesAfterLeave" INTEGER NOT NULL DEFAULT 20,
    "studyRoomHours" JSONB NOT NULL DEFAULT '[{"weekday":0,"open":"15:00","close":"22:00"},{"weekday":1,"open":"15:00","close":"22:00"},{"weekday":2,"open":"15:00","close":"22:00"},{"weekday":3,"open":"15:00","close":"22:00"},{"weekday":4,"open":"15:00","close":"22:00"},{"weekday":5,"open":"15:00","close":"22:00"},{"weekday":6,"open":"15:00","close":"22:00"}]',
    "studyRoomMaxTalkers" INTEGER NOT NULL DEFAULT 3,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpaceSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Avatar" (
    "userId" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#0ea5e9',
    "emoji" TEXT NOT NULL DEFAULT '',
    "nickname" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Avatar_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "LessonRoomVisit" (
    "id" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "enteredAt" TIMESTAMP(3) NOT NULL,
    "leftAt" TIMESTAMP(3),

    CONSTRAINT "LessonRoomVisit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LessonRoomVisit_lessonId_idx" ON "LessonRoomVisit"("lessonId");

-- CreateIndex
CREATE INDEX "LessonRoomVisit_userId_enteredAt_idx" ON "LessonRoomVisit"("userId", "enteredAt");

-- AddForeignKey
ALTER TABLE "Avatar" ADD CONSTRAINT "Avatar_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonRoomVisit" ADD CONSTRAINT "LessonRoomVisit_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LessonRoomVisit" ADD CONSTRAINT "LessonRoomVisit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
