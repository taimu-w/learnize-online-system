-- AlterTable
ALTER TABLE "AppSettings" DROP COLUMN "adminEmail",
ADD COLUMN     "headAdminId" TEXT;

-- AddForeignKey
ALTER TABLE "AppSettings" ADD CONSTRAINT "AppSettings_headAdminId_fkey" FOREIGN KEY ("headAdminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

