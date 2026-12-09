-- 自習室の会議室の設定（1人1回の時間・同時に入れる人数）
ALTER TABLE "SpaceSettings" ADD COLUMN "meetingRoomMinutes" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "SpaceSettings" ADD COLUMN "meetingRoomMaxPeople" INTEGER NOT NULL DEFAULT 3;

-- 通話の中継（Cloudflare TURN）を使った量の目安
CREATE TABLE "RelayUsage" (
    "id" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "bytes" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "RelayUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RelayUsage_dateKey_place_key" ON "RelayUsage"("dateKey", "place");
