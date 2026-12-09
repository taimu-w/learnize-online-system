# 公開（Render）の手順

## いまの形（2026-12-07〜）: 無料で公開

ユーザーの判断で、まず無料で公開する。**有料のサービスは現時点では使わない**（ユーザーの指示、2026-12-07）。有料に上げるのは、ユーザーが改めて決めたときだけ。

| もの | どこ | 費用 |
| --- | --- | --- |
| アプリ（Web Service） | Render の無料プラン（learnize-online-system、シンガポール） | 0円 |
| データベース | **Supabase の無料プラン** | 0円 |

### 無料の制限（知っておくこと）

- **Render の無料プランは、15分アクセスがないと眠る。** 眠っているあいだは1分ごとの処理（催促・リマインド・メール送信・学年の更新）が動かない。次にアクセスがあると30秒〜1分ほどで起きる
  - 対策: 外部の無料サービス（例: cron-job.org）で、`https://（アプリのURL）/api/health` を10分ごとに開くようにすると、眠らずにすむ
  - 無料の時間はワークスペース全体で月750時間。**同じワークスペースのほかの無料サービスと合計**なので、ずっと起こしておくと足りなくなることがある
- **Render の無料プランは、メールの送信（SMTP）の通信を止めている**（2025年9月から。ポート25・465・587）。そのため Gmail のアプリパスワード（SMTP）では送れない。**Gmail API（HTTPS）で送る**（下の「メールを送れるようにする」）。HTTPS は止められていない
- **Supabase の無料プランは、1週間データベースが使われないと一時停止する。** アプリが起きていれば毎分使うので止まらない。止まったら Supabase の画面から再開できる
- 無料プランでは Render の Shell が使えない（塾長のパスワード再設定は、手元から `DATABASE_URL` を指定して `npm run admin:set-password` を実行する）

### Supabase の準備（ユーザー）

1. Supabase で新しいプロジェクトを作る（地域は Tokyo / Northeast Asia）。データベースのパスワードを決めて控える
2. プロジェクトの「Connect」→ **Session pooler** の接続文字列（`postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`）をコピーし、パスワードを入れ、最後に `?sslmode=require` を付ける
   - Direct connection は IPv6 のみで Render からつながらないので使わない。Transaction pooler（6543番）も使わない
3. Render の learnize-online-system → Environment に `DATABASE_URL` として入れる（**チャットには貼らない**）

### Render の準備

- learnize-online-system（無料、シンガポール）。ブランチ `main` を自動でデプロイ（2026-12-07 に作業用のブランチから切り替え）
- ビルド: `npm ci --include=dev && npm run build`
- 起動: `npx prisma migrate deploy && npm start`（無料プランはデプロイ前のコマンドが使えないので、起動のときにデータベースの変更を反映する）
- Environment に入れるもの: `DATABASE_URL`（Supabase）、`ADMIN_LOGIN_CODE`、`ADMIN_INITIAL_PASSWORD`。後で `GMAIL_USER`・`GMAIL_CLIENT_ID`・`GMAIL_CLIENT_SECRET`・`GMAIL_REFRESH_TOKEN`（Gmail API）

## 将来の参考: データベースを Render の有料に移す（ユーザーが有料にすると決めたときだけ）

Supabase も Render も同じ PostgreSQL なので、**データベースごとコピーできる**。

1. Render で PostgreSQL（Basic-256mb、シンガポール）を作る
2. 移す作業のあいだはアプリを止める（Render の learnize-online-system → Suspend）。止めないと、コピー中の変更が失われる
3. 手元（PostgreSQL のツールが入ったPC）で、Supabase から書き出して Render に入れる
   ```bash
   pg_dump "SupabaseのSession poolerのURL" --no-owner --no-privileges --schema=public -Fc -f learnize.dump
   pg_restore --no-owner --no-privileges -d "RenderのExternal Database URL" learnize.dump
   ```
4. learnize-online-system の `DATABASE_URL` を Render のデータベースの **Internal Database URL** に変える → Resume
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
| `ADMIN_LOGIN_CODE` | システム管理者のログインコード（4桁の数字）。授業はしない。管理者は「管理者権限を持つ講師」 |
| `ADMIN_INITIAL_PASSWORD` | システム管理者の最初のパスワード（初回の起動で使う。ログイン後に変更） |
| `GMAIL_USER` | 塾用の Gmail アドレス（後で入れてもよい） |
| `GMAIL_APP_PASSWORD` | Gmail のアプリパスワード（有料プランなら SMTP が使える。Gmail API の値があればそちらを使う） |
| `APP_URL` | アプリのURL（Render が付ける `https://〜.onrender.com`。メールに載せる） |

- データベースの接続先（`DATABASE_URL`）は自動で入る
- デプロイのたびに、データベースの変更（マイグレーション）が自動で反映される（`preDeployCommand`）

## メールを送れるようにする（塾用の Gmail、Gmail API）

Render の無料プランでは SMTP（アプリパスワード）が使えないので、**Gmail API** で送る。無料。独自ドメインも要らない。
作業は**塾用の Gmail アカウントでログインして**行う（20〜30分）。途中で出てくる値（クライアントシークレット・更新用トークン）は**パスワードと同じ扱い**。チャットやコードには書かない。

### 1. Google Cloud のプロジェクトを作り、Gmail API を有効にする

1. https://console.cloud.google.com/ を開く（塾用の Gmail でログイン）。初めてなら利用規約に同意する（料金の登録は不要）
2. 上のプロジェクト選択 →「新しいプロジェクト」→ 名前（例: `learnize-mail`）→「作成」。作ったプロジェクトを選んでおく
3. 左のメニュー「API とサービス」→「ライブラリ」→「Gmail API」を検索 →「有効にする」

### 2. 同意画面（Google Auth Platform）を作る

1. 左のメニュー「API とサービス」→「OAuth 同意画面」（「Google Auth Platform」）→「開始」
2. アプリ名（例: `生徒管理アプリ`）、ユーザーサポートメール（塾用の Gmail）→ 次へ
3. 対象:「外部」→ 次へ → 連絡先のメール（塾用の Gmail）→ 次へ → 同意して「作成」
4. 左の「対象」（Audience）→「アプリを公開」→「確認」で**本番環境**にする
   - 「テスト」のままだと、更新用トークンが**7日で使えなくなり**、メールが止まる
   - Google の審査は不要（使うのは塾の Gmail 1つだけ）。後でログインするときに「Google で確認されていないアプリ」と出るが、自分で作ったものなので進んでよい

### 3. OAuth クライアントを作る

1. 左の「クライアント」→「クライアントを作成」
2. アプリケーションの種類:「ウェブ アプリケーション」、名前は自由（例: `learnize`）
3. 「承認済みのリダイレクト URI」に `https://developers.google.com/oauthplayground` を追加 →「作成」
4. 表示される**クライアント ID** と**クライアント シークレット**を控える（あとで Render に入れる）

### 4. 更新用トークン（refresh token）を取り出す

1. https://developers.google.com/oauthplayground を開く
2. **先に**右上の歯車 →「Use your own OAuth credentials」にチェック → 3. のクライアント ID とクライアント シークレットを入れる
   - これをせずに進むと、Playground 自身のクライアントのトークンになり、アプリでは「unauthorized_client」で使えない
3. 左の「Step 1」の下の入力欄に `https://www.googleapis.com/auth/gmail.send` と入れて →「Authorize APIs」
4. 塾用の Gmail を選ぶ →「Google で確認されていないアプリ」→「詳細」→「（アプリ名）に移動」→「続行」で許可する
   - 許可の画面に**自分で付けたアプリ名**（例: 生徒管理アプリ）が出ていれば正しい。「Google OAuth 2.0 Playground」と出ていたら、2. のチェックが外れている
   - 許可するのは「メールの送信」だけ（受信トレイを読む権限は渡さない）
5. 「Step 2」に戻ったら「Exchange authorization code for tokens」を押す → 表示される **Refresh token** を控える
6. 歯車の設定は、終わったら閉じてよい（Playground にはトークンを保存しない）

### 5. Render に入れる

Render の learnize-online-system →「Environment」に次の4つを入れて保存（自動で再起動する）。

| 環境変数 | 内容 |
| --- | --- |
| `GMAIL_USER` | 塾用の Gmail アドレス（差出人になる） |
| `GMAIL_CLIENT_ID` | 3. のクライアント ID |
| `GMAIL_CLIENT_SECRET` | 3. のクライアント シークレット |
| `GMAIL_REFRESH_TOKEN` | 4. の Refresh token |

### 6. 確かめる

1. 管理画面「曜日・時間・締め切り」で、塾長（管理者のトップ）の講師を選んで保存（その講師のメールアドレスが宛先）
2. 「通知の記録」の上の「メールの送信が設定されていません」が消え、「テストメールを送る」ボタンが出る
3. ボタンを押し、塾長の講師のメールアドレスにテストメールが届くか確かめる（迷惑メールのフォルダも）
   - 「認証に失敗しました（401）: unauthorized_client」と出たら、更新用トークンが別のクライアントで作られている。4. を、2. のチェックを入れてからやり直し、`GMAIL_REFRESH_TOKEN` を入れ直す。`GMAIL_CLIENT_ID`・`GMAIL_CLIENT_SECRET` が 3. と同じクライアントのものかも確かめる
   - 「認証に失敗しました（invalid_grant）」と出たら、更新用トークンが使えなくなっている。同意画面が「本番環境」か確かめ、4. をやり直して `GMAIL_REFRESH_TOKEN` を入れ直す

### 補足

- 未設定のあいだに作られた通知は「未送信（Gmail未設定）」として記録され、**後から設定してもまとめて送らない**（古い催促が届かないように）
- 送るのに失敗した通知は、3回まで送り直し、それでもだめなら「失敗」と記録する（「通知の記録」で理由が見える）
- Gmail の送信の上限は1日500通程度。この塾の規模（生徒10人・講師3人）では週150通程度
- 塾用の Gmail のパスワードを変えると、更新用トークンが使えなくなることがある。そのときは 4. と 5. をやり直す
- アプリの権限をやめたいとき: Google アカウントの「セキュリティ」→「サードパーティ製のアプリとサービス」から削除する
- 有料プランにした場合は、アプリパスワード（`GMAIL_APP_PASSWORD`、SMTP）でも送れる。Gmail API の4つの値が入っていれば、そちらが優先される

## 公開後に確かめること

- 4桁のシステム管理者でログインできる（`ADMIN_LOGIN_CODE` と `ADMIN_INITIAL_PASSWORD`）
- システム管理者のパスワードを変える画面は作らない。変えるときは開発者が `npm run admin:set-password` で再設定する（README）。それまでは `ADMIN_INITIAL_PASSWORD` の値がパスワード
- 「CSV取り込み」で旧システムの生徒・講師を入れる → 「生徒・講師の一覧」で管理者にする講師の「編集」→「管理者権限」 → 「担当講師」を設定 → 「曜日・時間・締め切り」で塾長（管理者のトップ）を選ぶ
- 管理者の講師は、自分の講師のコードと生年月日でログインし、メニューの「管理画面」から管理できる
- 「通知の記録」の「テストメールを送る」で、メールが届くこと

## 注意

- 時刻はアプリの中で日本時間として計算している（サーバーの地域に関係なく）
- サーバーの中で1分ごとに定時の処理（学年の更新・催促・リマインド・メールの送信）を動かしている。無料プランは15分アクセスがないと眠り、眠っているあいだは動かない（上の「無料の制限」の対策を参照）
