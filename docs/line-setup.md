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

## うまくいかないとき

管理画面の「LINE」タブ →「設定を確かめる」を押す（値そのものは表示しない）。

| 表示 | 原因と直し方 |
| --- | --- |
| アクセストークン: 要確認 | `LINE_CHANNEL_ACCESS_TOKEN` が違う、または発行し直して古くなった。「Messaging API設定」の **チャネルアクセストークン（長期）** を入れ直す |
| シークレットの形: 要確認 | `LINE_CHANNEL_SECRET` に別の値（アクセストークンなど）が入っている。チャネルシークレットは **32文字の英数字** |
| Webhook: 署名が合いません | `LINE_CHANNEL_SECRET` が、Webhook URL を設定したチャネルのものと違う（別のチャネルや LINE ログインのチャネルの値、または再発行前の値）。「チャネル基本設定」の **チャネルシークレット** を入れ直す |

- 値を入れ直したら Render の保存 → 再起動が終わる（1〜2分）のを待ってから、LINE Developers の「検証」を押す。「成功」になれば、コードを送り直す
- 前後の空白・改行・引用符は、アプリが取り除く
- 2026-12-07: 本番で Webhook が「署名が合いません」（401）になったため、この確認の画面を追加した
