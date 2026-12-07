# LINE 公式アカウントの準備（ユーザー）

LINE 通知（`docs/spec/09-line.md`）を使うための準備。**無料**（コミュニケーションプラン、月200通まで）。
値（チャネルシークレット・チャネルアクセストークン）は **Render の画面にだけ入れる。チャットやコードには書かない。**

## 1. LINE 公式アカウントを作る

1. LINE Official Account Manager（https://manager.line.biz/）で、塾の LINE 公式アカウントを作る（プランは無料のコミュニケーションプラン）
2. 設定 →「Messaging API」→「Messaging API を利用する」。プロバイダーを作る（例: 塾の名前）

## 2. チャネルの値を取る（LINE Developers）

LINE Developers（https://developers.line.biz/console/）で、上で作られたチャネルを開く。

1. 「チャネル基本設定」の **チャネルシークレット** → Render の `LINE_CHANNEL_SECRET`
2. 「Messaging API設定」の一番下、**チャネルアクセストークン（長期）** を「発行」→ Render の `LINE_CHANNEL_ACCESS_TOKEN`
3. 同じ「Messaging API設定」で
   - **Webhook URL**: `https://learnize-app.onrender.com/api/line/webhook` →「更新」
   - **Webhookの利用**: オン
   - **Webhookの再送**: オン（Render の無料プランはアプリが眠っていることがあり、最初の Webhook に間に合わないことがあるため）
   - 「検証」を押して「成功」と出ればよい（眠っていると失敗することがあるので、アプリを一度開いてからもう一度）

## 3. 応答の設定（LINE Official Account Manager）

設定 →「応答設定」で

- **Webhook**: オン
- **応答メッセージ**: オフ（オンだと、コードを送ったときに自動の返事が二重に出る）
- **あいさつメッセージ**: オフ（友だち追加のときは、アプリが連携の案内を返す）

## 4. アプリに設定する

1. Render の learnize-app → Environment に `LINE_CHANNEL_SECRET` と `LINE_CHANNEL_ACCESS_TOKEN` を入れて保存（自動で再起動する）
2. 管理画面の「LINE」タブで、**友だち追加のURL** を保存する（LINE Official Account Manager の「友だち追加ガイド」→ URL。`https://lin.ee/…`）
3. 同じタブで、塾長自身も連携してみる:「コードを出す」→ スマホの LINE で公式アカウントにコードを送る →「連携しています」になれば準備完了
4. 生徒・講師には、アプリの「LINE」タブから連携してもらう（未連携の人には今までどおりメール）

## 知っておくこと

- 月200通を超えると LINE では送れなくなる。その分はアプリがメールで送り直す。今月の通数は管理画面の「LINE」タブで見られる
- 生徒・講師が公式アカウントをブロックすると、その人の連携は外れ、メールで届くようになる
