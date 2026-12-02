---
title: '部署方式与存储'
description: '选择 Docker 或 Cloudflare，为管理后台、组件和接口配置一个浏览器可访问的网关。'
order: 6
---

## Docker 与 SQLite

按[快速开始](/docs)启动默认 Compose 配置。数据库和私有对象保存在 `blua-data` 卷。默认只向本机的 8080 端口提供服务。公开部署时，通过 TLS 反向代理访问，并将 `PUBLIC_ORIGIN` 设置为对外 HTTPS 来源。

让代理覆盖 `X-Real-IP`。在 `TRUSTED_PROXY_IPS` 中只填写 Blua 实际看到的代理连接 IP，以便按读者地址限流。直接连接时留空。

## PostgreSQL

新建实例时，设置 URL 安全的随机 `POSTGRES_PASSWORD`，例如 `openssl rand -hex 24` 的输出。在运行 Compose 的 shell 中选择两个配置文件，之后的预配和维护命令也要使用这组文件。

```sh
export COMPOSE_FILE=compose.yaml:compose.postgres.yaml
docker compose up --build -d
```

PostgreSQL 使用单独的数据库卷。更换已有实例的后端时，按[恢复流程](/docs/operations/backups)迁移数据。

## Cloudflare Workers

本地开发使用 Node 24 和 pnpm 12.3.4。在仓库根目录准备依赖、迁移和演示站点，然后在三个终端中分别启动 API、网关和任务处理器。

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

本地网关位于 `http://127.0.0.1:5173`，API 位于 `http://127.0.0.1:8787`。种子站点标识为 `pk_demo`。API 和任务处理器需使用相同的存储。

远程环境需要控制与数据两个 D1 数据库、私有内容 R2 桶、队列与死信队列，以及从网关到 API 的 Service Binding。使用环境专用的配置和真实资源 ID，在切换流量前应用两个数据库的迁移。通过 `pnpm account:provision` 生成所有者 SQL 并应用到控制库，将生成的账号 ID 设为 `ADMIN_USER_ID`。该命令读取 `ACCOUNT_EMAIL`、`ACCOUNT_PASSWORD` 和新建私有文件路径 `ACCOUNT_SQL`。

配置正式的 `PUBLIC_ORIGIN`、`CURSOR_SECRET`、`BETTER_AUTH_SECRET` 及启用的 Turnstile 凭据。网关在同一来源提供 `/account`、`/api/auth`、`/v1` 和 `/embed.js`。

评论配图上传需要 API Worker 的 `IMAGES` 绑定。上传转码计入账号的图片转换用量，审核通过后从 R2 读取成品。Docker 部署使用 sharp 在本机转码。如果前面有反向代理，并希望接收 16 MiB 的原图，请将请求体上限设为至少 17 MiB。[Cloudflare Images 计量说明](https://developers.cloudflare.com/images/optimization/binding/)

## 私有对象

Docker 的两种 SQL 后端都可改用 R2。一起填写 `R2_ENDPOINT`、`R2_BUCKET`、`R2_ACCESS_KEY_ID` 和 `R2_SECRET_ACCESS_KEY`。迁移对象存储时暂停写入和后台投递，连同 `erased/` 记录复制整个对象库，核对数量和字节数后切换配置。
