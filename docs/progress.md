# 進捗

最終更新: 2026-12-08

## 現在の状況

**最初のリリースは公開済み。リリース前の確認を進めている。** 後のリリースの勤怠・LINE・振り返り・質問・チャットに加え、専用ルーム（ビデオ・ホワイトボード・画面共有）と自習室（アバター空間）も実装済み（2026-12-07）。2026-12-08: 勤怠をルームの入退室から自動で入れる（前の授業が延びて遅れた分を考える）、ルームに前の授業が延びているお知らせ、自習室の見た目を描き直し（家具・床・中庭、家具をよけて歩く）、特別授業（登録・お知らせ・欠席・Daily のルーム・勤怠。Daily のキーは後で設定）、勤怠の開始は「授業の開始以降に講師がいた時刻」（前の授業が延びたら前の生徒が出た1分後から）、自習室をドット絵のゲームの見た目に（アバターを組み立てる・座る・小さな地図・拡大）。

- 公開先: Render 無料 + Supabase 無料（**有料のサービスは現時点では使わない**。ユーザーの指示、2026-12-07）
  - Render: learnize-app（`srv-dcb5nr7lk1mc73ceeff0`、無料、シンガポール）https://learnize-app.onrender.com
  - main に push すると Render が自動でデプロイし、起動時に `prisma migrate deploy` でマイグレーションが反映される
  - 手順は `docs/deploy.md`
- メールは Gmail API で送る（Render の無料プランは SMTP を止めているため）。未設定のあいだは「通知の記録」に残るだけ
- 試し用のCSV: `docs/samples/trial-*.csv`（架空の生徒10人・講師3人）
- テスト: 315件（`npm test`）
- 画面の構成（2026-12-07 見直し）:
  - 生徒・講師（スマホ）: 画面の下に固定したナビ（ホーム／提出／振り返り／チャット／メニュー）。質問・勤怠・設定は「メニュー」から。「設定」に LINE 連携・マイページ・ログアウトをまとめた（`/student/settings`・`/teacher/settings`。前の `/me`・`/line` は設定に転送）。提出したらホームに戻り「〜を提出しました」と出す。ホームに次の週の提出の状況
  - 塾長（PC）: 左のメニュー（毎週の作業／やりとり／生徒・講師／設定）。たためる。狭い画面は ☰。`/admin` は日程調整を開く（生徒・講師の一覧は `/admin/users`）
  - 日程調整: 講師ごとの色、マスごとに空いている講師・行ける生徒、講師・生徒での絞り込み、「空いている人の一覧」表示。リフレクションの追加（`/admin/schedule/new`）・編集（`/admin/schedule/lessons/:id`）は別の画面

## 機能ごとの状況

| 機能 | 仕様 | 状況 |
| --- | --- | --- |
| ログイン・初回登録・マイページ（生徒・講師は生年月日でログイン） | `spec/02-auth.md` | ✅ |
| 管理画面（CSV取り込み、生徒・講師、担当、教科、設定、今週休み） | `spec/03-admin.md` | ✅ |
| 講師・生徒の提出 | `spec/04-submission.md` | ✅ |
| 自動調整 | `spec/05-auto-scheduler.md` | ✅ |
| 修正・確定・確定後の変更・欠席連絡 | `spec/06-confirm-and-changes.md` | ✅ |
| メール通知・定時の処理 | `spec/07-notifications.md` | ✅（Gmail API の準備はユーザー） |
| 勤怠（リリース2） | `spec/08-attendance.md` | ✅ |
| LINE 連携・通知（リリース2） | `spec/09-line.md` | ✅（LINE 公式アカウントの準備はユーザー、`docs/line-setup.md`） |
| 振り返り・質問機能（リリース3） | `spec/10-reflections-and-questions.md` | ✅（添付は R2 の準備が必要、`docs/r2-setup.md`） |
| チャット（リリース5） | `spec/11-chat.md` | ✅ |
| リフレクションの専用ルーム（リリース4: ビデオ・音声・チャット・ホワイトボード・画面共有） | `spec/12-rooms.md` | ✅（中継の TURN は任意、`docs/rooms-setup.md`） |
| 特別授業（登録・お知らせ・欠席・Daily のルーム・勤怠） | `spec/14-special-lessons.md` | ✅（Daily のアカウントと `DAILY_API_KEY` はユーザーが後で設定、`docs/rooms-setup.md`） |
| アバター空間（自習室、リリース6） | `spec/13-study-space.md` | ✅ |

## 次にやること

1. リリース前の確認（`docs/release-check.md` の一覧で、公開したアプリを通しで確かめる）
2. Gmail API の準備（ユーザー）→ 管理画面の「テストメールを送る」で確認
3. 眠らせない設定（cron-job.org、ユーザーが後で行う）。設定するまでは、サーバーが止まっている間の催促・リマインドが遅れるおそれがある
4. LINE 公式アカウント（`docs/line-setup.md`）・Cloudflare R2（`docs/r2-setup.md`）の準備（ユーザー）
5. 未決の確認事項 Q23〜Q27（`docs/open-questions.md`）
6. Daily のアカウントを作り、Render に `DAILY_API_KEY` を入れる（ユーザー、`docs/rooms-setup.md`）
7. ルーム・自習室・特別授業を、実際の端末（PC の講師とスマホの生徒）で試す。つながらない回線があれば Cloudflare TURN を設定する
