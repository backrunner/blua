---
title: 'ホスティングとストレージ'
description: 'Docker と Cloudflare の構成を確認し、管理画面・ウィジェット・API を同じ公開ゲートウェイで提供します。'
order: 6
---

## Docker と SQLite

既定の Compose 構成は[クイックスタート](/docs)に沿って起動します。SQLite と非公開オブジェクトは `blua-data` ボリュームに保存されます。公開時はループバックの 8080 番ポートの前に TLS リバースプロキシを置き、`PUBLIC_ORIGIN` を公開 HTTPS オリジンに設定します。

プロキシで `X-Real-IP` を上書きします。`TRUSTED_PROXY_IPS` には Blua から見えるプロキシの接続元 IP を指定すると読者ごとにレート制限がかかります。直接接続の場合は空欄にします。

## PostgreSQL

新規構築時に `openssl rand -hex 24` などで URL に使用できるランダムな `POSTGRES_PASSWORD` を設定します。以下の二つの Compose ファイルを選び、管理者の作成や保守時も同じ組み合わせで実行します。

```sh
export COMPOSE_FILE=compose.yaml:compose.postgres.yaml
docker compose up --build -d
```

PostgreSQL は別のデータベースボリュームを使います。既存データを移行する場合は[復元手順](/docs/operations/backups)に従います。

## Cloudflare Workers

ローカル開発では Node 24 と pnpm 12.3.4 を使います。リポジトリのルートで依存関係、マイグレーション、デモサイトを準備し、API、ゲートウェイ、ジョブを別々のターミナルで起動します。

```sh
pnpm install --frozen-lockfile
pnpm db:seed:local
```

```sh
pnpm dev:api
```

```sh
pnpm dev:admin:worker
```

```sh
pnpm --filter @blua/jobs-worker dev
```

ゲートウェイは `http://127.0.0.1:5173`、API は `http://127.0.0.1:8787` です。デモ用サイトキーは `pk_demo` です。API とジョブには同じストレージを設定します。

リモート環境では制御用・データ用の D1、非公開の R2 バケット、キューとデッドレターキュー、ゲートウェイから API への Service Binding を用意します。環境専用の設定に実際の ID を登録し、両 DB にマイグレーションを適用してから公開します。`pnpm account:provision` に `ACCOUNT_EMAIL`、`ACCOUNT_PASSWORD`、新規の非公開ファイルパス `ACCOUNT_SQL` を渡し、生成された SQL を制御 DB に適用します。出力されたアカウント ID を `ADMIN_USER_ID` に設定します。

`PUBLIC_ORIGIN`、`CURSOR_SECRET`、`BETTER_AUTH_SECRET`、使用する Turnstile の認証情報を設定します。`/account`、`/api/auth`、`/v1`、`/embed.js` は同じゲートウェイのオリジンから配信します。

コメント画像を受け付ける API Worker には `IMAGES` バインディングが必要です。アップロード時の変換はアカウントの画像変換枠に計上され、承認済み画像は R2 から配信されます。Docker では sharp がローカルで変換します。リバースプロキシ経由で 16 MiB の画像を受け付ける場合は、リクエストボディの上限を 17 MiB 以上に設定してください。[Cloudflare Images の課金](https://developers.cloudflare.com/images/optimization/binding/)

## 非公開オブジェクト

どちらの Docker 構成でもオブジェクトは R2 に保存できます。`R2_ENDPOINT`、`R2_BUCKET`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` を一緒に設定します。移行時は書き込みと配信を停止し、`erased/` を含むすべてのオブジェクトをコピーします。件数とバイト数を確認してから切り替えます。
