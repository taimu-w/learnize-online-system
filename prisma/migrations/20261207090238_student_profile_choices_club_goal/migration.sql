-- AlterTable
ALTER TABLE "StudentProfile" ADD COLUMN     "club" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "firstChoiceSchool" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "goal" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "secondChoiceSchool" TEXT NOT NULL DEFAULT '';
