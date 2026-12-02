---
title: '常见问题'
description: '从浏览器里看到的现象定位来源配置、页面标识、审核状态或存储问题。'
order: 8
---

## 组件没有显示

打开浏览器网络面板，检查 `embed.js` 是否从 Blua 公共网关返回 JavaScript。确认 `endpoint` 拼写、`site-key` 以及脚本上的 `type="module"`。在宿主的 CSP 中允许从网关加载模块、请求接口和读取头像。使用 HTTPS 页时也要使用 HTTPS 网关。

## 来源不被接受或 iframe 被拒绝

在文章页面的控制台查看 `location.origin`，把该值与 **设置 → 站点 → 允许的来源** 对照。`localhost` 和 `127.0.0.1` 是不同主机，端口不同也要分别登记。对于 iframe，检查 `referrerpolicy="origin"`、宿主的 `frame-src` 和网关返回的 `frame-ancestors`。

## 同一篇文章出现空讨论串

检查组件与旧页面是否使用相同的网关、`site-key` 和 `page-key`。如果改标题或切换模板后换了键，恢复原键即可重新显示原来的讨论串。

## 别人看不到留言或图片

在后台 **评论** 中按站点查找待审项，检查人工审核、规则或外部过滤器的决定。图片提交需要可用站点配额、图片描述和管理员批准。批准后用独立浏览器会话复查。

## 检查私有实例

```sh
docker compose ps
docker compose logs --tail 80 blua
```

检查容器状态、配置值是否齐全、卷是否挂载。当需要还原数据时，先保留现有卷，再按[备份与恢复](/docs/operations/backups)在隔离环境验证。
