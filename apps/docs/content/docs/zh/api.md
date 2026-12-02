---
title: 'API 参考'
description: '读取一页讨论串、使用游标翻页，并查阅与当前源码一致的 OpenAPI 3.1 契约。'
order: 9
---

## 获取讨论串

以下为只读请求。将网关、站点标识和页面标识换成自己的值。浏览器跨站访问时，宿主来源须在站点设置中登记。

```sh
curl --get 'https://blua.example/v1/sites/garden/bootstrap' \
  --data-urlencode 'pageKey=spring-swallows' \
  --data-urlencode 'sort=newest'
```

`site` 和 `page` 描述讨论串所属站点和文章，`threads.roots` 是当前页的顶层评论，`threads.repliesByRoot` 按根评论 ID 提供回复预览。使用响应的 `ETag` 重新验证时，未变化的请求可返回 `304`。

## 翻页

顶层评论使用 `GET /v1/sites/{siteKey}/comments`。传入相同的 `pageKey`、`sort`，以及上次响应提供的 `cursor` 值。读取某条根评论的更多回复，使用 `GET /v1/sites/{siteKey}/comments/{commentId}/replies`。将游标视为不透明值。

## 接口契约

从页面顶部下载 OpenAPI JSON（`/openapi.json`），查看路径、HTTP 方法、请求字段与状态码。该文件与仓库中的 `apps/api-worker/openapi/openapi.json` 使用同一份数据。自定义阅读界面可使用 `@blua/embed` 导出的 `createBluaApiClient`；参见[框架接入与 SSR](/docs/embed/frameworks#ssr)。
