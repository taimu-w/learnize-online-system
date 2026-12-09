-- 自習室のアバターをドット絵のキャラクターにする（絵文字の顔はやめる）
ALTER TABLE "Avatar" DROP COLUMN "emoji",
ADD COLUMN "skin" INTEGER,
ADD COLUMN "hair" TEXT,
ADD COLUMN "hairColor" TEXT,
ADD COLUMN "outfit" TEXT,
ADD COLUMN "bottom" TEXT,
ADD COLUMN "accessory" TEXT,
ALTER COLUMN "color" SET DEFAULT '#4fa3e0';
