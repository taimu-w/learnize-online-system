/** 入力の確認（zod）でよく使う形。メッセージは画面にそのまま出す */
import { z } from "zod";
import { DATE_KEY_RE, parseHHMM } from "../shared/time.js";

/** 時刻 "HH:mm"（00:00〜23:59） */
export const hhmmSchema = z.string().refine((s) => parseHHMM(s) !== null, "時刻は HH:mm の形で入力してください");

/** 日付キー "YYYY-MM-DD"。message で案内を変えられる */
export const dateKeySchema = (message = "日付は YYYY-MM-DD の形で指定してください") => z.string().regex(DATE_KEY_RE, message);
