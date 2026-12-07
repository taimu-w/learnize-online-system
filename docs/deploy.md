# 公開（Render）の手順

段階6d。費用の目安は **約13ドル/月**（Web Service Starter 約7ドル + PostgreSQL Basic-256mb 約6ドル）。上限の月1万円に収まる。
設定はリポジトリの `render.yaml`（ブループリント）にまとめてある。

## 1. Render で作る

1. Render にログインし、「New」→「Blueprint」→ このリポジトリを選ぶ
2. `render.yaml` のとおり、Web Service（learnize-app）と PostgreSQL（learnize-db）が作られる（地域はシンガポール）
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

## 2. メールを送れるようにする（塾用の Gmail）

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
