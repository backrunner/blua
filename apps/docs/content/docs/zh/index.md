---
title: '运行你的第一个评论区'
description: '用 Docker 和 SQLite 在本机启动 Blua，为一篇文章接入评论。'
order: 1
---

## 准备实例

在 Blua 源码目录中操作。需要 Docker Compose 和 OpenSSL。已有管理员提供实例时，可以直接从[嵌入指南](/docs/embed)开始。

```sh
cp .env.example .env
chmod 600 .env
```

在新建的 `.env` 中填写以下值。

| 配置                                  | 本机设置                                                  |
| ------------------------------------- | --------------------------------------------------------- |
| `PUBLIC_ORIGIN`                       | `http://localhost:8080`                                   |
| `CURSOR_SECRET`、`BETTER_AUTH_SECRET` | 分别运行一次 `openssl rand -hex 32`，每项使用不同的输出。 |
| `ADMIN_USER_ID`                       | 用 `uuidgen` 生成一个固定 UUID，后续升级继续使用。        |
| `BACKUP_KEY`                          | 运行 `openssl rand -base64 32`，将密钥另存一份以便恢复。  |

```sh
docker compose up --build -d
docker compose ps
```

## 创建管理员

通过密码管理器或安全的交互式输入，在当前 shell 中导出 `ACCOUNT_EMAIL` 和 `ACCOUNT_PASSWORD`。密码至少 12 个字符。首次创建管理员时运行下面的命令。

```sh
docker compose exec -T -e ACCOUNT_EMAIL -e ACCOUNT_PASSWORD blua \
  node --import tsx apps/private/src/provision.ts --owner
unset ACCOUNT_PASSWORD
```

用浏览器访问 `http://localhost:8080/account`，登录后选择 **打开管理后台**。

## 连接第一篇文章

1. 在 **设置 → 站点** 中添加站点，例如 `garden`。将文章页面的实际来源加入允许列表，例如 `http://localhost:3000`。协议、主机名和端口都要匹配。
2. 打开 **组件**，选择该站点，并输入固定页面标识，例如 `spring-swallows`。
3. 打开 **嵌入代码**，复制 HTML 到文章下方。用已登记的来源打开页面，输入昵称并留言。
4. 刷新页面确认评论仍在。启用人工审核时，在后台的 **评论** 中批准，然后用另一浏览器查看。

对外提供服务时，用 HTTPS 网关替换回环地址。[部署方式与存储](/docs/operations/hosting)说明了反向代理、PostgreSQL 和 Workers 的配置。
