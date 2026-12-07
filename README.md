# Learnize 生徒管理アプリ

オンライン学習塾の生徒管理アプリ（ログイン、日程調整、自動調整、塾長の管理画面、メール通知）。

- 開発の案内: [CLAUDE.md](CLAUDE.md)
- 仕様・計画・進捗: [docs/](docs/)

## 塾長がパスワードを忘れたとき（開発者向け）

本番のDBに接続して次を実行する。

```bash
DATABASE_URL="本番の接続文字列" npm run admin:set-password -- 新しいパスワード
```
