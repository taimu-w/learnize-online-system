-- AlterTable
ALTER TABLE "AppSettings" ADD COLUMN     "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailOffKinds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "lineEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lineOffKinds" TEXT[] DEFAULT ARRAY[]::TEXT[];
