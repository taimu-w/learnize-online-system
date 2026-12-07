# 公開（Render）の手順

## いまの形（2026-12-07〜）: 無料で公開

ユーザーの判断で、まず無料で公開する。**有料のサービスは現時点では使わない**（ユーザーの指示、2026-12-07）。有料に上げるのは、ユーザーが改めて決めたときだけ。

| もの | どこ | 費用 |
| --- | --- | --- |
| アプリ（Web Service） | Render の無料プラン（learnize-app、シンガポール） | 0円 |
| データベース | **Supabase の無料プラン** | 0円 |

### 無料の制限（知っておくこと）

- **Render の無料プランは、15分アクセスがないと眠る。** 眠っているあいだは1分ごとの処理（催促・リマインド・メール送信・学年の更新）が動かない。次にアクセスがあると30秒〜1分ほどで起きる
  - 対策: 外部の無料サービス（例: cron-job.org）で、`https://（アプリのURL）/api/health` を10分ごとに開くようにすると、眠らずにすむ
  - 無料の時間はワークスペース全体で月750時間。**同じワークスペースのほかの無料サービスと合計**なので、ずっと起こしておくと足りなくなることがある
- **Render の無料プランは、メール（SMTP）の送信ができない場合がある。** Gmail を設定して送れなかったときは、有料に上げずに、まずユーザーと相談する（有料の Starter は約7ドル/月）
- **Supabase の無料プランは、1週間データベースが使われないと一時停止する。** アプリが起きていれば毎分使うので止まらない。止まったら Supabase の画面から再開できる
- 無料プランでは Render の Shell が使えない（塾長のパスワード再設定は、手元から `DATABASE_URL` を指定して `npm run admin:set-password` を実行する）

### Supabase の準備（ユーザー）

1. Supabase で新しいプロジェクトを作る（地域は Tokyo / Northeast Asia）。データベースのパスワードを決めて控える
2. プロジェクトの「Connect」→ **Session pooler** の接続文字列（`postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`）をコピーし、パスワードを入れ、最後に `?sslmode=require` を付ける
   - Direct connection は IPv6 のみで Render からつながらないので使わない。Transaction pooler（6543番）も使わない
3. Render の learnize-app → Environment に `DATABASE_URL` として入れる（**チャットには貼らない**）

### Render の準備

- learnize-app（無料、シンガポール）。ブランチ `claude/practical-lovelace-s7m27a` を自動でデプロイ
- ビルド: `npm ci --include=dev && npm run build`
- 起動: `npx prisma migrate deploy && npm start`（無料プランはデプロイ前のコマンドが使えないので、起動のときにデータベースの変更を反映する）
- Environment に入れるもの: `DATABASE_URL`（Supabase）、`ADMIN_LOGIN_CODE`、`ADMIN_INITIAL_PASSWORD`。後で `GMAIL_USER`・`GMAIL_APP_PASSWORD`

## 将来の参考: データベースを Render の有料に移す（ユーザーが有料にすると決めたときだけ）

Supabase も Render も同じ PostgreSQL なので、**データベースごとコピーできる**。

1. Render で PostgreSQL（Basic-256mb、シンガポール）を作る
2. 移す作業のあいだはアプリを止める（Render の learnize-app → Suspend）。止めないと、コピー中の変更が失われる
3. 手元（PostgreSQL のツールが入ったPC）で、Supabase から書き出して Render に入れる
   ```bash
   pg_dump "SupabaseのSession poolerのURL" --no-owner --no-privileges --schema=public -Fc -f learnize.dump
   pg_restore --no-owner --no-privileges -d "RenderのExternal Database URL" learnize.dump
   ```
4. learnize-app の `DATABASE_URL` を Render のデータベースの **Internal Database URL** に変える → Resume
5. アプリで生徒・授業が見えることを確かめてから、Supabase のプロジェクトを消す
- 所要時間は、この規模なら数分。データ（利用者・提出・授業・通知の記録など）はすべてそのまま移る

## 将来の参考: 有料の形（いまは使わない）

以下は、アプリとデータベースの両方を Render の有料にした形。**いまは使わない。** `render.yaml` は無料の形になっているので、有料にするときは plan と databases を書き足す。

段階6d。費用の目安は **約13ドル/月**（Web Service Starter 約7ドル + PostgreSQL Basic-256mb 約6ドル）。上限の月1万円に収まる。

### Render で作る（有料にするとき）

1. Render にログインし、「New」→「Blueprint」→ このリポジトリを選ぶ
2. Web Service（Starter）と PostgreSQL（Basic-256mb）にする（地域はシンガポール）
3. 作るときに、次の秘密の値を入れる（**コードやチャットには書かない**）

| 環境変数 | 内容 |
| --- | --- |
| `ADMIN_LOGIN_CODE` | 塾長のログインコード（4桁の数字） |
| `ADMIN_INITIAL_PASSWORD` | 塾長の最初のパスワード（初回の起動で使う。ログイン後に変更） |
| `GMAIL_USER` | 塾用の Gmail アドレス（後で入れてもよい） |
| `GMAIL_APP_PASSWORD` | Gmail のアプリパスワード（後で入れてもよい） |
| `APP_URL` | アプリのURL（Render が付ける `https://〜.onrender.com`。メールに載せる） |

- データベースの接続先（`DATABASE_URL`）は自動で入る
- デプロイのたびに、データベースの変更（マイグレーション）が自動で反映される（`preDeployCommand`）

## メールを送れるようにする（塾用の Gmail）

1. 塾用の Gmail アカウントで、2段階認証を有効にする
2. Google アカウントの「アプリパスワード」で16文字のパスワードを発行する
3. Render の learnize-app → Environment に `GMAIL_USER`・`GMAIL_APP_PASSWORD` を入れて保存（自動で再起動）
4. 塾長の管理画面「通知の記録」の上に出ている「メールの送信が設定されていません」が消えれば完了

- 未設定のあいだに作られた通知は「未送信（Gmail未設定）」として記録され、**後から設定してもまとめて送らない**（古い催促が届かないように）
- Gmail の送信の上限は1日500通程度。この塾の規模（生徒10人・講師3人）では週150通程度

## 3. 公開後に確かめること

- 塾長でログインできる（`ADMIN_LOGIN_CODE` と `ADMIN_INITIAL_PASSWORD`）
- 塾長のパスワードを変える: Render の learnize-app → Shell で `npm run admin:set-password -- 新しいパスワード`
- 「CSV取り込み」で旧システムの生徒・講師を入れる → 「担当講師」を設定 → 「曜日・時間・締め切り」で塾長のメールアドレスを入れる
- 「通知の記録」でテストの通知が送られていること

## 注意

- 時刻はアプリの中で日本時間として計算している（サーバーの地域に関係なく）
- サーバーの中で1分ごとに定時の処理（学年の更新・催促・リマインド・メールの送信）を動かしている。Starter プランは止まらないので、時刻どおりに動く（無料プランは使わない: 止まると時刻どおりに送れない）
