-- 曜日ごとの授業の時間帯（例: 土曜だけ午前も、月曜だけ早めから）
ALTER TABLE "AppSettings" ADD COLUMN "weekdayTimeRanges" JSONB NOT NULL DEFAULT '{}';
