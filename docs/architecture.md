# コードの構成と書き方の決まり

このファイルは、コードを読む・直す人（Claude Code を含む）向けの案内です。
機能の仕様は `docs/spec/`、技術の選び方は `docs/tech-stack.md`、フォルダの一覧は `CLAUDE.md` にあります。
ここでは「どこに何を書くか」と「共通の部品」をまとめます。

## 全体の形

```
画面（src/web, React）
   │  fetch（src/web/api.ts）・WebSocket（src/web/rtc/socket.ts）
   ▼
API（src/server/routes/*.ts, Fastify）   … 入力の確認・権限・応答の形だけ
   │
   ▼
サービス（src/server/<機能>/*.ts）        … 仕様のルール・DB の読み書き
   │
   ├─ DB（Prisma 7 / PostgreSQL）
   ├─ 通知（src/server/notify/）→ 送信待ち → Gmail API / LINE
   ├─ 添付（src/server/attachments/）→ Cloudflare R2
   └─ 通話（src/server/rtc/）→ Cloudflare TURN / Daily

自動調整（src/scheduler/）… DB にも画面にも依存しない純粋な処理。src/server/scheduler/build-input.ts が DB から入力を作る
画面とサーバーで共通（src/shared/）… 型・時刻・名前・役割など
```

- **ルート（routes/）は薄く**: 入力を `parseInput` で確かめ、サービスを呼び、結果を返すだけにする。ルールはサービスに書く
- **サービスは Fastify に依存しない**: 引数で `db`・`now`（時刻）などを受け取る。テストから直接呼べる
- **外のサービスは差し替えられる形にする**: `Mailer`・`LineClient`・`FileStore`・`DailyProvider`・`IceProvider`・`Notifier`。
  環境変数が無いときは「使えない」実装（`notConfiguredMailer` など）を使い、アプリは動き続ける。テストは偽物（`memoryStore`・`fakeDaily()`・`recordingNotifier()`）を使う
- 組み立ては `src/server/app.ts`（`buildApp`）。本番の起動は `src/server/index.ts` が環境変数から部品を作って渡す

## エラーの返し方（`src/server/errors.ts`）

- 画面に理由を伝えたいときは **`AppError`（またはそれを継承したエラー）を throw する**。ルートで try/catch はしない
  - 共通のエラーハンドラが、`status` と本文 `{ error: code, message }` で返す
  - 機能ごとのエラー: `LessonError`（409 LESSON）、`ScheduleError`（409、どのルールに引っかかったかの `check` も返す）、
    `RoomError`（403/404/409 ROOM）、`DailyError`（502、画面には決まった文だけ）など
- 入力の確認は `parseInput(schema, value, { message?, code? })`。合わなければ 400。
  エラーコードは画面ごとに `INVALID_INPUT` と `BAD_REQUEST` を使い分けているので、変えるときは画面とテストも確かめる
- 見つからないときは `notFound()`（404）
- 想定外のエラーは Fastify の既定の扱い（500）。ログに残る
- ログイン・権限は `requireRole(...)`（`app.ts`）。401 UNAUTHORIZED / 403 FORBIDDEN

## 時刻（日本時間）

- すべて **日本時間（Asia/Tokyo、+09:00 固定）** で考える。計算は `src/shared/time.ts` の関数を使い、`new Date()` の地域時刻の関数（`getHours` など）は使わない
  - 日付は `"2026-12-14"` の形の文字列（dateKey）、時刻は `"14:30"`（HH:MM）で持つ
  - よく使うもの: `toJst`・`jstHHMM`・`jstDateTime(dateKey, hhmm)`・`jstDayStart`・`addDays`・`mondayOf`・`weekPoint`・`jstMonthKey`・`jstMonthStart`・`monthDateRange`
  - 時間の長さは `MINUTE_MS`・`HOUR_MS`・`DAY_MS` を使う（`60_000` などを直接書かない）
- 「今」は **`Clock`**（`src/server/clock.ts`）から受け取る。サービスには `now: Date` を渡す。テストは時刻を進められる
- 開発で締め切りの前後を試すときは `.env` の `DEV_FAKE_NOW`（本番では無視）

## 名前・役割など、共通の小さな関数（`src/shared/`）

| 関数 | 場所 | 用途 |
| --- | --- | --- |
| `fullName(u)` | `names.ts` | 「姓 名」 |
| `codeAndName(u)` | `names.ts` | 「ログインコード 姓 名」（塾長の選択肢など） |
| `personName(u)` | `names.ts` | 名前が空なら役割名（「塾長」など）。ルーム・チャットの表示 |
| `ROLE_LABEL`・`roleFromLoginCode` | `roles.ts` | 役割の表示名、ログインコードから役割 |
| `EMAIL_RE` | `email.ts` | メールアドレスの形 |
| `normalizeStudentField` | `profile-types.ts` | 生徒の項目の整え方（全角・半角をそろえる） |

サーバーだけで使うもの:

| 関数・定数 | 場所 | 用途 |
| --- | --- | --- |
| `hhmmSchema`・`dateKeySchema` | `server/schemas.ts` | zod の時刻・日付の形 |
| `SUBJECT_ORDER` | `server/admin/subjects.ts` | 教科の並び順 |
| `findWeek`・`getOrCreateWeek` | `server/admin/weeks.ts` | 週（月曜の dateKey）を探す・作る |
| `getSettings` | `server/admin/settings.ts` | アプリの設定（管理画面で変える値） |

画面だけで使うもの:

| 部品 | 場所 | 用途 |
| --- | --- | --- |
| `Card`・`Button`・`Notice` など | `web/ui.tsx` | 見た目をそろえる小さな部品 |
| `usePolling(fn, ms, enabled)` | `web/usePolling.ts` | 一定の間隔で読み直す（タブが隠れているあいだは止める） |
| `homePath(role, adminPath?)` | `web/auth.tsx` | 役割ごとのホーム（ルームから戻る先など） |
| `ControlButton`・`ReactionPicker` など | `web/room/media-ui.tsx` | ルーム・自習室で共通の部品 |
| `HomeIcon`・`MicIcon` など | `web/icons.tsx` | 線のアイコン（SVG）。画面に絵文字は使わず、これを使う（2026-12-09、ユーザーの指示） |

画面の幅（2026-12-09、ユーザーの指示: 講師・生徒が PC・タブレットでもきれいに見えるように）:

- 生徒・講師の画面はスマホ・タブレット・PC のどれでも使う。Tailwind の `md`（768px）を境に、スマホは下のナビ、タブレット・PC は左のメニュー（`pages/HomeLayout.tsx`）
- 管理者の画面は `lg`（1024px）から左のメニュー。それより狭いときは左上のボタンで開く（`pages/admin/AdminLayout.tsx`）
- 横に広い表は `overflow-x-auto` の枠に入れ、grid の列は `minmax(0,1fr)` にする（中身に押されて画面の外にはみ出さないように）

画面のファイルの分け方:

- `src/web/pages/` には、ルーティングから開く画面（入口）を置く。大きくなる画面は、部品をその機能のフォルダに分ける
  - 自習室 `web/study/`: `StudySpace.tsx`（中の画面）、`useStudyRoom.ts`（接続）、`scene.ts`（canvas に描く）、`motion.ts`（動き・クリック・声の大きさ）、`PeoplePanel.tsx`
  - ルーム `web/lesson-room/`: `RoomCall.tsx`（中の画面。自習室の会議室も同じ画面を使う）、`useLessonCall.ts`（接続・ホワイトボード・チャット）、`Preview.tsx`（入る前の確認）、`EndedScreen.tsx`、`RoomChat.tsx`
  - チャット `web/chat/`: `RoomList.tsx`・`ChatRoom.tsx`・`MessageBubble.tsx`・`PersonPicker.tsx`・`GroupEditor.tsx`
  - 振り返り `web/reflections/`: `ReflectionCard.tsx`・`ReflectionForms.tsx`
  - 予定表 `web/pages/admin/schedule/`: `Board.tsx`（週の表）・`BoardControls.tsx`・`AvailabilityGrid.tsx`（授業の編集の表）・`helpers.ts`（空きの計算）
- 描く・動かす・計算するだけの処理は、React に依存しない `.ts` に分ける（`scene.ts`・`motion.ts`・`whiteboard-draw.ts`・`helpers.ts`）

## 通知の流れ（`src/server/notify/`）

```
出来事（NotifyEvent: 週の確定・授業の変更・欠席・質問・特別授業）
   │ notifier.notify(event)                      … サービスが呼ぶ（notifier.ts）
   ▼
だれに何を送るか（email-notifier.ts）＋ 文面（messages.ts）
   │ enqueue                                     … 送信待ち（NotificationLog）に入れる。dedupeKey で二度入らない
   ▼
送る（outbox.ts の deliverPending、1分ごとの定時の処理）
   ├─ LINE（連携していて preferLine の通知）… 送れなければメールに切り替える
   └─ メール（Gmail API）… 失敗したら最大3回
```

- 定時の通知（催促・リマインド）は `jobs/reminders.ts`、チャットの未読は `chat/unread-notify.ts` が同じ送信待ちに入れる
- 文面はすべて `messages.ts` に置く（生徒あてには講師名を出さない）
- どの通知を LINE で送るかは `docs/spec/07-notifications.md`・`09-line.md` の表のとおり

## 定時の処理（`src/server/jobs/`）

`startJobScheduler`（`runner.ts`）が1分ごとに動く。

1. 年に1回などの処理（`JOBS`。例: 学年の更新）… 実行した記録を `JobRun` に残し、二重に実行しない
2. 催促・リマインドを送信待ちに入れる（`reminders.ts`）
3. チャットの未読のお知らせ（`chat/unread-notify.ts`）
4. 送信待ちを送る（`notify/outbox.ts`）
5. 保存期間を過ぎた添付を消す（`attachments/service.ts`）

## リアルタイム（ルーム・自習室、`src/server/realtime/`）

- WebSocket は `/api/ws` の1本（`routes/rooms.ts`）。`Hub`（`hub.ts`）が接続を受け、入った場所（`LessonRoom`・`StudyRoom`・自習室の会議室 `MeetingRoom`）に処理を渡す
- 中継（TURN）を使った量は、画面が WebRTC の統計から測って30秒ごとに `{ t: "relay" }` で送り（`web/rtc/mesh.ts` の `startRelayReporter`）、`rtc/relay-usage.ts` が日と場所ごとに足す。管理画面「外部サービス」（`server/external/service.ts`）に出す
- 映像・音声はサーバーを通らない（P2P）。サーバーは合図（SDP・ICE）と、ホワイトボード・チャット・入退室を中継する
- 入れるかどうかは入るたびにサーバーが確かめる（`rooms/service.ts` の `checkLessonRoomAccess`）
- サーバーは1台の前提で、だれがどこにいるかはメモリに持つ。入退室の記録（勤怠に使う）は DB に残す
- 特別授業の通話は Daily（`rtc/daily.ts`）。こちらはサーバーがトークンを作るだけ

## テスト（`tests/`）

- `npm test`。テスト用の DB（`TEST_DATABASE_URL`）を使う。各テストの最初に `resetData()`（`tests/helpers.ts`）でデータを片付ける
- API のテストは `buildApp` に偽物の部品を渡し、`app.inject` で呼ぶ。時刻は `Clock` で進める
- 自動調整は DB なしのテスト（`scheduler.test.ts`）と、DB から入力を作るテスト（`scheduler-db.test.ts`）

## 新しい機能を足すとき

1. 仕様を `docs/spec/` に書く（決まっていない点は `docs/open-questions.md`）
2. データの形を `prisma/schema.prisma` に足し、`docs/spec/01-data-model.md` に説明を書く
3. 画面とサーバーで共通の型を `src/shared/<機能>-types.ts` に書く
4. サービス（`src/server/<機能>/service.ts`）にルールを書き、エラーは `AppError` を継承して throw する
5. ルート（`src/server/routes/<機能>.ts`）を足し、`app.ts` で登録する
6. 画面（`src/web/pages/`）と `src/web/api.ts` に呼び出しを足す
7. テストを足し、`npm run typecheck` と `npm test` を通す
