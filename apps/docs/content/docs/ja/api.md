---
title: 'API リファレンス'
description: 'スレッドの取得とカーソルを使ったページ送りを確認し、現行ソースの OpenAPI 3.1 定義を参照できます。'
order: 9
---

## スレッドを取得する

読み取り専用のリクエストです。ゲートウェイ、サイトキー、ページキーを自分の値に変更します。ブラウザーからクロスオリジンで利用する場合は親ページのオリジンを登録します。

```sh
curl --get 'https://blua.example/v1/sites/garden/bootstrap' \
  --data-urlencode 'pageKey=spring-swallows' \
  --data-urlencode 'sort=newest'
```

`site` と `page` はサイトと記事を表します。`threads.roots` に現在の親コメントが入り、`threads.repliesByRoot` には親 ID ごとの返信プレビューが入ります。`ETag` で再検証すると、変更がない場合は `304` が返ります。

## ページ送り

親コメントの続きは `GET /v1/sites/{siteKey}/comments` を使います。同じ `pageKey` と `sort` を渡し、前の応答の継続値を `cursor` に指定します。返信一覧の続きは `GET /v1/sites/{siteKey}/comments/{commentId}/replies` から取得します。カーソルの値はそのまま使用してください。

## API 定義

ページ上部の OpenAPI JSON（`/openapi.json`）をダウンロードすると、パス、HTTP メソッド、項目、ステータスコードを確認できます。リポジトリの `apps/api-worker/openapi/openapi.json` を配信しています。独自 UI には `@blua/embed` の `createBluaApiClient` を利用できます。[SSR の例](/docs/embed/frameworks#ssr)も参照してください。
