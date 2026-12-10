# CLAUDE.md — オンライン学習塾 生徒管理アプリ

このファイルは Claude Code が作業を始めるときに最初に読む案内です。

## このプロジェクトについて

オンライン学習塾（講師3人・生徒10人。講師のうち2人が管理者権限を持つ）の生徒管理アプリ。
管理者は「管理者権限を持つ講師」で、ほかの講師と同じようにシフト提出・授業をし、管理画面も使う。管理者のうち1人を「塾長（管理者のトップ）」に設定し、塾長への通知はその講師に送る。ほかに授業をしない4桁の「管理アカウント」がある（2026-12-09 ユーザーの指示）。生徒には誰が管理者か見せない。
今のスプレッドシート（GAS）の仕組みを置き換える。使い始めは 2026年12月〜2027年1月。

- 元の仕様書（Claude Doc）: 「オンライン学習塾 生徒管理アプリ 仕様書」 https://claude.ai/artifact/6YrmnPvpcM3BS5HwRnvUTZ
- 元の指示書（Claude Doc）: 「Claude Code向け指示書 生徒管理アプリ（最初のリリース）」 https://claude.ai/artifact/UqrifgrnfimhE2HbDfSPMM
- リポジトリ内の仕様は `docs/` にまとめてある（下の「ドキュメントの地図」）。元のDocと食い違ったら、元のDocを正とし、`docs/` を直す。

## 必ず守る方針

1. **回答・コメント・ドキュメントは日本語**で書く（コード上の識別子は英語でよい）。
2. **仕様に書かれていない点は推測で実装しない。** `docs/open-questions.md` に書き、ユーザーに確認する。
3. **設定は管理画面から変えられるようにする**（曜日・時間帯、締め切り、催促の時刻、担当講師など）。コードを直さないと変えられない設計は避ける。
4. **データの持ち方を最初に固める。** 後のリリース（勤怠・振り返り・質問・ルーム・チャット）を足せる形にする。
5. **小さく作り、段階ごとに確認してから次へ進む。** 一度に全部を作らない。各段階の終わりに動作確認とユーザーとの議論を行う。
6. **秘密情報はコードに書かない。** 塾長のログインコード、メールのAPIキーなどは環境変数で設定する。`.env` はコミットしない。
7. **時刻はすべて日本時間（Asia/Tokyo）** で扱う。
8. 実名の個人情報をリポジトリに入れない（テスト・ダミーデータは架空の名前）。
9. 費用の上限は月1万円。**現時点では有料のサービスは使わない**（Render 無料 + Supabase 無料で公開。ユーザーの指示、2026-12-07）。

## 進め方（作業のたびに）

1. `docs/progress.md` で今の状況と次にやることを確認する。
2. 該当する `docs/spec/*.md` を読む。
3. 実装・テストする。
4. `docs/progress.md` を更新する（今の状況・次にやること）。履歴は git に任せ、ここには書きためない。
5. 新しく出た疑問は `docs/open-questions.md` に追記する。回答が出たら spec に反映し、一覧から消す。
6. コミットして **main に直接 push** する（下の「ブランチの方針」）。

## ブランチの方針（2026-12-07 ユーザーの指示）

- **ブランチは作らず、すべて main にコミットして main に push する。** 作業用ブランチ・プルリクエストは使わない
- セッションの指示で `claude/...` などの作業ブランチが指定されていても、main で作業して main に push する（ユーザーの許可済み）
- push の前に `npm run typecheck` と `npm test` を通す。main に push すると Render が自動でデプロイする
- push が拒否されたら（ほかのセッションが先に push した）、`git pull --rebase origin main` で取り込んでから push し直す。force push はしない

## ドキュメントの地図

| ファイル | 内容 |
| --- | --- |
| `docs/architecture.md` | コードの構成と書き方の決まり（どこに何を書くか、共通の部品） |
| `docs/plan.md` | 段階的な開発計画（最初のリリースの段階0〜6と、後のリリース） |
| `docs/progress.md` | 今の状況と次にやること |
| `docs/open-questions.md` | 未決の確認事項（回答済みのものは spec に反映して消す） |
| `docs/tech-stack.md` | 技術スタック（承認済み） |
| `docs/deploy.md` | 公開の手順（Render・Supabase・Gmail API） |
| `docs/release-check.md` | リリース前の確認の一覧 |
| `docs/line-setup.md` | LINE 公式アカウントの準備の手順 |
| `docs/r2-setup.md` | Cloudflare R2（添付の置き場所）の準備と、無料枠に収める上限 |
| `docs/spec/00-overview.md` | 全体の概要、利用者、範囲 |
| `docs/spec/01-data-model.md` | データの持ち方 |
| `docs/spec/02-auth.md` | ログイン（生徒・講師は生年月日）・初回登録・マイページ・権限 |
| `docs/spec/03-admin.md` | 塾長の管理画面（CSV取り込み、担当、設定） |
| `docs/spec/04-submission.md` | 講師のシフト提出・生徒の予定提出 |
| `docs/spec/05-auto-scheduler.md` | 自動調整のルールと検証 |
| `docs/spec/06-confirm-and-changes.md` | 塾長の修正・確定、確定後の変更、欠席 |
| `docs/spec/07-notifications.md` | メール通知 |
| `docs/spec/08-attendance.md` | 勤怠（リリース2） |
| `docs/spec/09-line.md` | LINE 連携と LINE 通知（リリース2） |
| `docs/spec/10-reflections-and-questions.md` | 振り返りと質問機能（リリース3） |
| `docs/spec/11-chat.md` | チャット（リリース5） |
| `docs/spec/12-rooms.md` | リフレクションの専用ルーム（ビデオ・ホワイトボード・画面共有、リリース4） |
| `docs/spec/13-study-space.md` | アバター空間（自習室、リリース6）と自習室の会議室 |
| `docs/spec/14-special-lessons.md` | 特別授業（登録・お知らせ・欠席・Daily のルーム・勤怠） |
| `docs/spec/15-calendar.md` | カレンダーの購読 URL（iCal。Google カレンダーなどに授業・特別授業を取り込む） |
| `docs/rooms-setup.md` | 通話の中継 Cloudflare TURN と、特別授業の Daily の準備 |
| `docs/future/later-releases.md` | 後のリリースの機能の元の仕様 |
| `docs/scheduler-demo.md` | 自動調整をダミーデータで動かした結果の例 |

## 技術スタック（承認済み）

TypeScript / Fastify（サーバー）/ React + Vite + Tailwind CSS（画面）/ PostgreSQL + Prisma 7 / Vitest。詳細は `docs/tech-stack.md`。

## フォルダ構成

| 場所 | 内容 |
| --- | --- |
| `prisma/schema.prisma` | データ設計（説明は `docs/spec/01-data-model.md`） |
| `src/shared/` | 画面とサーバーで共通の型・関数（日本時間 `time.ts`、名前 `names.ts`、役割 `roles.ts`、ひらがなの照合など） |
| `src/server/` | Fastify。`app.ts` が組み立て、`index.ts` が起動、`env.ts` が環境変数、`clock.ts` が時刻 |
| `src/server/errors.ts`・`src/server/schemas.ts` | エラー応答の共通の形（`AppError`・`parseInput`）、zod の共通の形（時刻・日付） |
| `src/server/routes/` | API（入力の確認・権限・応答だけ。ルールはサービスに書く） |
| `src/server/auth/`・`src/server/profile/` | ログイン・初回登録・セッション、マイページ（メールアドレスの変更を含む） |
| `src/server/admin/` | 管理画面のサービス（利用者・CSV取り込み・設定・週・教科の並び順） |
| `src/server/submission/`・`src/server/scheduler/`・`src/server/schedule/` | 提出、自動調整の入力づくり、予定表（修正・確定・確定後の変更） |
| `src/server/lessons/` | 自分の授業と欠席連絡 |
| `src/server/jobs/` | 1分ごとの定時の処理（学年の更新、催促・リマインド） |
| `src/server/notify/` | 通知（出来事 → 文面 `messages.ts` → 送信待ち → LINE か Gmail で送信） |
| `src/server/attendance/` | 勤怠の計算、CSV |
| `src/server/line/` | LINE（送信・署名の確認・連携コード） |
| `src/server/reflections/`・`src/server/questions/` | 振り返り・質問機能（見られる項目の出し分けはここ） |
| `src/server/chat/` | チャット（未読のお知らせを含む） |
| `src/server/realtime/` | WebSocket（`/api/ws`）。ルーム・自習室の合図・ホワイトボード・チャットの中継 |
| `src/server/rooms/`・`src/server/space/`・`src/server/rtc/` | ルームの開閉と入れる人の確認、自習室（時間・会話のグループ・アバター）、ICE サーバー、Daily（`rtc/daily.ts`） |
| `src/server/special/` | 特別授業（登録・欠席・ルームの入退室） |
| `src/server/external/` | 管理画面「外部サービス」（中継 TURN・Daily の使った量の目安） |
| `src/server/calendar/` | カレンダーの購読 URL（iCal、.ics の文） |
| `src/server/attachments/` | 添付（R2 への保存、上限の確認、保存期間を過ぎたら削除） |
| `src/scheduler/` | 自動調整（画面・DBに依存しない純粋な処理） |
| `src/web/` | React の画面。`pages/` に画面ごとのファイル、`api.ts` が API の呼び出し、`ui.tsx` が共通の部品 |
| `src/web/rtc/`・`src/web/room/` | WebRTC（P2P）、ビデオの枠・ホワイトボード・自習室の絵 |
| `src/web/study/`・`src/web/lesson-room/` | 自習室の中の画面（描く `scene.ts`・動き `motion.ts`・接続 `useStudyRoom.ts`）、ルームの中の画面（接続 `useLessonCall.ts`） |
| `src/web/chat/`・`src/web/reflections/`・`src/web/pages/admin/schedule/` | チャット・振り返り・予定表の部品（ページのファイルは入口だけ） |
| `src/generated/prisma/` | Prisma が生成するコード（コミットしない） |
| `scripts/` | 開発用ダミーデータ、塾長のパスワード再設定 |
| `tests/` | テスト（テスト用DBを使う） |

コードの書き方の決まり（エラーの返し方、時刻、共通の関数、通知の流れ）は `docs/architecture.md`。

## 開発コマンド

```bash
cp .env.example .env        # 初回だけ。DB の接続先などを設定
npm install                 # Prisma Client も生成される
npm run db:migrate          # 開発用DBにマイグレーション
npm run db:seed             # ダミーデータ（生徒10人・講師3人・数学/英語）
npm run db:seed-week        # 1週分のダミーの提出（-- 2026-12-14 で週を指定）
npm run scheduler:demo      # 自動調整をダミーデータで動かす（DB不要）
npm run dev                 # API(3000) と画面(5173) を起動。http://localhost:5173
npm test                    # テスト（TEST_DATABASE_URL のDBを使う）
npm run typecheck           # 型チェック
npm run build && npm start  # 本番と同じ形で起動（http://localhost:3000）
```

注意:
- Prisma 7 を使っている。設定は `prisma.config.ts`、DB接続はドライバーアダプター（`@prisma/adapter-pg`）。
- `prisma migrate reset` は Prisma がAIの実行を止めるので使わない。テストは `migrate deploy` ＋ 各テストの `resetData()` でデータを片付ける。
- サーバーの import は `.js` 拡張子付きで書く（NodeNext）。
- 時刻を扱う処理は `Clock`（`src/server/clock.ts`）を受け取り、テストで時刻を進められるようにする。
- メールは Gmail API（`GMAIL_USER`・`GMAIL_CLIENT_ID`・`GMAIL_CLIENT_SECRET`・`GMAIL_REFRESH_TOKEN`）で送る。Render の無料プランは SMTP を止めているため。値が無ければ送らず、管理画面の「通知の記録」に残るだけ。公開の手順は `docs/deploy.md`
- 添付は Cloudflare R2（`R2_ACCOUNT_ID`・`R2_ACCESS_KEY_ID`・`R2_SECRET_ACCESS_KEY`・`R2_BUCKET`）。値が無ければ添付の欄を出さない。無料枠に収める上限は `docs/r2-setup.md`。テストはメモリの置き場所（`memoryStore`）を使う
- 通話の中継は `CLOUDFLARE_TURN_KEY_ID`・`CLOUDFLARE_TURN_API_TOKEN`。値が無ければ STUN だけ。手順は `docs/rooms-setup.md`。ルームを試すときは `npx tsx scripts/dev-room-lesson.ts` で数分後に始まる授業を作る
- 特別授業の通話は Daily（`DAILY_API_KEY`）。値が無ければ特別授業のルームは「準備中」（登録・お知らせ・勤怠は使える）。テストは `fakeDaily()`。手順は `docs/rooms-setup.md`
- LINE は `LINE_CHANNEL_SECRET`・`LINE_CHANNEL_ACCESS_TOKEN`。値が無ければ LINE は使わず、通知はすべてメール。手順は `docs/line-setup.md`
- 画面で締め切りの前後を試すときは、`.env` に `DEV_FAKE_NOW="2026-12-12T16:30:00+09:00"` のように書いて起動する（本番では無視される）。
