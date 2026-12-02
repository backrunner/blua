---
title: '最初のコメント欄を作る'
description: 'Docker と SQLite を使って Blua をローカルで起動し、記事にコメント欄を設置します。'
order: 1
---

## インスタンスを準備する

Blua のソースディレクトリで作業します。Docker Compose と OpenSSL を用意してください。既存のインスタンスを利用する場合は[埋め込みガイド](/docs/embed)に進めます。

```sh
cp .env.example .env
chmod 600 .env
```

作成した `.env` に以下の値を設定します。

| 設定                                  | ローカルで使う値                                             |
| ------------------------------------- | ------------------------------------------------------------ |
| `PUBLIC_ORIGIN`                       | `http://localhost:8080`                                      |
| `CURSOR_SECRET`、`BETTER_AUTH_SECRET` | 各項目に `openssl rand -hex 32` を個別に実行した結果を設定。 |
| `ADMIN_USER_ID`                       | `uuidgen` で生成した UUID。アップグレード後も同じ値を使用。  |
| `BACKUP_KEY`                          | `openssl rand -base64 32` の出力。復元に備えて別途保管。     |

```sh
docker compose up --build -d
docker compose ps
```

## 管理者を作成する

パスワードマネージャーなどの安全な入力方法で、現在のシェルに `ACCOUNT_EMAIL` と `ACCOUNT_PASSWORD` をエクスポートします。パスワードは 12 文字以上です。初回のみ次を実行します。

```sh
docker compose exec -T -e ACCOUNT_EMAIL -e ACCOUNT_PASSWORD blua \
  node --import tsx apps/private/src/provision.ts --owner
unset ACCOUNT_PASSWORD
```

ブラウザーで `http://localhost:8080/account` にアクセスし、ログイン後に **管理画面を開く** を選びます。

## 記事を接続する

1. **設定 → サイト** で `garden` などのサイトを追加します。記事を配信するオリジン（例 `http://localhost:3000`）を許可します。スキーム、ホスト名、ポートを一致させます。
2. **コンポーネント** でサイトを選び、`spring-swallows` などの固定ページキーを入力します。
3. **埋め込みコード** の HTML を記事末尾に貼ります。登録済みのオリジンで記事を開き、ニックネームを入力して投稿します。
4. ページを再読み込みして投稿を確認します。手動審査を有効にしている場合は管理画面の **コメント** で公開し、別のブラウザーでも確認します。

公開時にはループバックアドレスを HTTPS ゲートウェイに変更します。リバースプロキシ、PostgreSQL、Workers の設定は[ホスティングとストレージ](/docs/operations/hosting)を参照してください。
