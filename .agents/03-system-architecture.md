# Blua 总体架构

## 1. 架构目标

架构优先保证以下性质：

1. 公共评论读取路径短、可缓存，外部通知和深度审核不进入关键路径。
2. 任意站点嵌入时仍能正确处理来源、身份和跨站浏览器限制。
3. 所有租户数据显式带站点作用域，扩容到多个 D1 data shard 时不改变 API。
4. D1、R2 和 Queue 之间不存在虚假的分布式事务假设，失败可以重放和修复。
5. UI、业务规则和供应商 API 通过稳定契约解耦。
6. 公共缓存、身份 overlay、外部 egress 和资源预算是显式安全边界，不能靠 handler 约定或供应商默认值维持。

## 2. 系统上下文

```text
┌─────────────────────┐       HTTPS/CORS        ┌──────────────────────┐
│ 用户站点 + Blua SDK │ ───────────────────────▶ │ blua-api Worker      │
└─────────────────────┘                          │ Hono + Better Auth   │
                                                └──────────┬───────────┘
┌─────────────────────┐    same-origin proxy /              │
│ SvelteKit Admin     │ ─── Service Binding ────────────────┤
└─────────────────────┘                                      │
                                                             ▼
                                            ┌──────────────────────────┐
                                            │ Control D1               │
                                            │ auth/site/member/router  │
                                            └──────────────────────────┘
                                                             │ shard lookup
                                                             ▼
                                            ┌──────────────────────────┐
                                            │ Data D1 shard(s)         │
                                            │ page/comment/outbox/...  │
                                            └────────────┬─────────────┘
                                                         │
                          ┌──────────────────────────────┼──────────────────┐
                          ▼                              ▼                  ▼
                 ┌────────────────┐             ┌──────────────┐   ┌─────────────┐
                 │ R2 + Asset     │             │ Queues       │   │ Cache/CDN   │
                 │ Worker         │             └──────┬───────┘   └─────────────┘
                 └────────────────┘                    ▼
                                              ┌───────────────────┐
                                              │ blua-jobs Worker  │
                                              └─────────┬─────────┘
                                                        ▼
                                  Turnstile / moderation / email / Discord /
                                  Telegram / Bark / custom HTTPS providers
```

## 3. 部署单元

| 单元 | 职责 | 不负责 |
| --- | --- | --- |
| `blua-api` | 公共 API、管理 API、Better Auth、同步规则、写入和 outbox 快速派发 | 批量通知、长耗时模型、对象清理 |
| `blua-jobs` | Queue consumer、outbox drain、异步审核、通知、清理、导入导出任务 | 公共请求渲染 |
| `blua-assets` | R2 授权上传、对象读取、响应头、图片/头像缓存边界 | 评论权限和管理 UI |
| `blua-admin` | SvelteKit SSR/静态资源、同源管理体验 | 直接访问 D1/R2 |
| `blua-docs` | 接入文档和示例，可独立发布 | 生产控制面 |
| `blua-egress`（条件单元） | 自定义 URL、远程媒体等高风险出网的统一 allowlist、redirect、response 和预算边界 | 业务 policy、secret 持久化、公开代理任意 URL |

MVP 可以让 `api` 和 `jobs` 来自同一个源码包，但必须作为不同 Worker 部署，以便分别设置 CPU、并发、绑定、日志采样和发布节奏。`assets` 在资源不足时可暂时作为 API 路由，1.0 前应拆分。固定 endpoint 的官方 provider 可先由 jobs 中的 typed adapter 调用；多租户自定义 endpoint、头像/媒体代理只有在 DNS rebinding/实际连接目标控制 spike 通过后才可启用，并优先经独立 `blua-egress`。如果 Worker 平台不能可靠约束实际目标，则使用固定 host allowlist/受控外部 egress 或关闭该功能。

## 4. 数据平面

### 4.1 Control D1

保存低频、全局和身份相关数据：

- Better Auth 的 user/session/account/verification/rate-limit 表。
- site、site origin、membership、role、provider config metadata。
- site 到 data shard 的路由。
- 全局审计索引、部署级配置版本和任务索引。

控制面不保存评论正文，也不承担公共评论列表查询。

### 4.2 Data D1 shards

保存一个或多个站点的高频业务数据：

- page、comment、revision、mention、vote、view aggregate。
- moderation decision、notification inbox/delivery。
- outbox、idempotency、import mapping、site-scoped audit。

MVP 只有 `DATA_00`。代码仍必须通过 `ShardRouter` 获取数据库，禁止业务模块直接读取固定 `env.DATA_00`。新增 shard 时，只增加 Worker binding、路由配置和运维流程。

### 4.3 R2

R2 保存：

- 评论图片和其他允许的附件。
- 头像代理缓存和生成的缩略对象。
- 导入包、导出包、对象 manifest 和校验和。
- 审计归档、备份导出和大于 D1 适宜大小的诊断产物。

评论的原始 Markdown 和清洗 HTML 保存在 data D1。正文与状态、审核结果、outbox 必须能通过一个 D1 atomic batch 提交；把正文拆到 R2 会破坏该性质并使列表变成 N+1 对象读取。

### 4.4 Shard 路由

```text
siteKey -> Control D1 site record -> shardId -> generated Env binding map -> Data D1
```

- `siteKey` 是公开稳定键，内部使用不可变 `siteId`。
- `ShardRouter` 只接受控制面返回的枚举 shard ID，不接受用户提供 binding 名。
- 常用站点元数据可通过 Cache API 短时缓存；配置版本进入 cache key。
- 后续可给 bootstrap 响应签发短期 `siteRoutingToken`，减少同一页面会话重复查询控制面。token 必须签名并绑定 `siteId`、`shardId`、origin、expiry 和 config version。
- 迁移站点 shard 时进入 `moving` 状态并暂停该站点写入，完成导出、导入、校验后原子切换路由。1.0 不实现在线双写迁移。

## 5. 同步请求流程

### 5.1 评论首屏读取

```text
SDK
  -> GET /v1/sites/{siteKey}/bootstrap?pageKey=...
  -> 校验 Origin/站点状态
  -> 读取或缓存站点公开配置 + shard route
  -> 查询内部 public body cache
  -> Data D1 session 查询 page、统计、root comments、首批 replies
  -> 生成只含 published 投影的 ETag/public body
  <- public bootstrap payload

SDK with guest/embed identity (parallel, when needed)
  -> GET /v1/sites/{siteKey}/viewer?pageKey=...
     Authorization or Blua-Guest-Token
  -> auth + site/origin scope + primary/consistent read
  <- viewer capabilities + author-visible pending overlay
     Cache-Control: private, no-store
```

设计要求：

- 匿名首屏使用一次 public bootstrap；已有 guest/embed identity 时，public bootstrap 与 private viewer overlay 并发而非串行，避免 waterfall。
- public bootstrap 只含公开配置、page、统计和 `published` threads，永不含 viewer、capability、通知状态、作者 pending 或 credential 派生字段。
- 任何携带 `Authorization`、Cookie、`Blua-Guest-Token` 或 `Blua-Consistency-Token` 的读取都不能读写 shared cache，统一返回 `private, no-store`。
- 回复以 root ID 批量查询，不按评论逐条查询。
- 后续页使用 opaque keyset cursor。
- 提交者依靠乐观 UI 与 private overlay/consistency token 看到自己的写入；consistency token 不改变 public representation。

### 5.2 评论创建

```text
SDK
  -> POST comment + Idempotency-Key + actor credential + optional Turnstile token
  -> origin/site/page/auth/schema/rate checks
  -> deterministic moderation rules
  -> optional bounded-time synchronous provider
  -> render + sanitize Markdown
  -> D1 batch(comment, revision, counters, moderation, outbox, idempotency)
  -> return published|pending + consistency token
  -> ctx.waitUntil(best-effort outbox dispatch)
```

关键约束：

- 外部 provider 有硬超时；超时按站点 policy 转为 `pending` 或规则降级。
- D1 commit 之前不发送通知。
- Queue send 失败不回滚已提交评论；scheduled outbox drain 会重试。
- 创建响应中的 HTML 来自服务器 renderer，客户端先用相同共享 renderer 做乐观预览但在响应后替换。

### 5.3 管理操作

```text
Browser -> blua-admin same-origin endpoint -> Service Binding -> blua-api
        -> Better Auth session + fresh session check + RBAC
        -> Data D1 mutation + audit + outbox
```

管理浏览器不直接持有 D1/R2/Queue 凭据。管理端不依赖 `api.example` 上的第三方 Cookie。

### 5.4 社交登录

```text
Embed SDK creates state + PKCE verifier
  -> opens first-party Blua auth popup
  -> Better Auth OAuth flow and first-party session
  -> API creates one-time code bound to site/origin/PKCE
  -> popup postMessage(code, state) to exact opener origin and closes
  -> SDK exchanges code + verifier
  <- short-lived site-scoped access token + rotating session credential
```

不允许 `postMessage('*')`，不把 Better Auth Cookie 用作任意嵌入站点的主认证方式，也不把长期 bearer token 放入 URL fragment。

## 6. 异步事件流程

### 6.1 Transactional outbox

每次会产生外部副作用的业务写入，在同一 data D1 batch 中插入 `outbox_events`：

```text
业务事务 -> outbox(eventId, aggregateId, type, payloadVersion, occurredAt)
       commit
       -> best-effort Queue send
       -> mark dispatched

scheduled drainer -> scan undispatched rows -> Queue send -> mark dispatched
```

Queue 是至少一次投递，因此：

- `eventId` 在创建时生成并保持稳定。
- consumer 以 `(eventId, handler)` 或业务 delivery key 去重。
- 每条 message 独立 try/catch，并显式 `ack()` 或 `retry()`。
- 永久错误进入可查询的失败状态/DLQ，不能无限重试。

### 6.2 评论事件 fan-out

```text
comment.created
  -> async moderation (when required)
  -> notification planner
      -> inbox delivery
      -> email delivery
      -> Discord delivery
      -> Telegram delivery
      -> Bark delivery
  -> aggregate/analytics update
```

planner 先生成稳定的 `notification_deliveries`，provider worker 再发送。一个 provider 的失败不阻塞其他 provider。

## 7. 一致性模型

### 7.1 D1

- 写入发往 primary。
- 开启 read replication 后，普通只读请求使用 `withSession('first-unconstrained')` 获取低延迟顺序一致读取。
- 写后读、审核操作和需要最新配置的请求使用上一次 D1 bookmark 或 `first-primary`。
- API 把 bookmark 包装为 `Blua-Consistency-Token`；SDK 在有限时间内回传，不将其作为权限凭据。
- 计数和实体状态在同一 D1 batch 内更新；不依赖先读后写的应用层竞争窗口。

### 7.2 D1 与 R2

D1 与 R2 之间没有原子事务：

- 上传先进入 `tmp/{uploadId}`，D1 创建 asset reservation。
- 评论事务只引用已 finalize 的 asset。
- finalize/关联失败的对象由 scheduled job 清理。
- 删除先在 D1 标记不可见并写 cleanup outbox，再幂等删除 R2 对象。
- 对象不存在时删除任务视为成功。

R2 binding 读写具有强一致性，但经公共自定义域缓存的对象仍受 HTTP cache 行为影响，因此公开对象使用内容寻址/版本化 key，不覆盖原 key。

### 7.3 Queue 与外部 provider

- Queue 可能重复投递。
- 外部 provider 调用携带可用的 idempotency key；provider 不支持时由本地 delivery 状态去重。
- 网络超时后结果可能未知，重试前先按 provider 能力查询状态，或接受同一 idempotency key 重放。

## 8. 缓存策略

| 数据 | 策略 | 失效方式 |
| --- | --- | --- |
| 站点公开配置 | Worker 内部 Cache API body，key 带 site/config version | 配置更新 bump version；短 hard TTL |
| Public bootstrap/分页 | Worker 内部 public body cache，soft/hard expiry 起步 15/45 秒；只含 published 投影 | page `content_version`、config/renderer/API version 进入新 key；旧 key 到期 |
| Viewer/作者 pending/consistency read | `private, no-store`，不接触 shared cache | 每次认证/授权并按需 primary/bookmark read |
| 管理/Auth/DSR/导出 API | `private, no-store` | 不缓存；撤销/权限即时检查 |
| R2 公共安全衍生图 | 内容寻址，`immutable` 长缓存 | 新对象 key，不覆盖 |
| Quarantine/原图/导出/备份 | private、授权读取、`no-store` | 状态/短期 token/生命周期 |
| 头像代理 | 内容 hash/profile version，短期负缓存 | 新 version；禁止按任意远程 URL 直接 cache |

公共 body cache 的不变量：

1. Worker **先**解析 `siteKey`、读取当前 active Origin policy 并校验请求 Origin，之后才 `cache.match()`；cache 命中不能绕过来源/站点状态。
2. 缓存键由内部 canonical builder 生成，至少包含 `siteId`、`pageId/pageKey hash`、sort、cursor/filter hash、API major、renderer version、config version 和 page content version。用户不能提供完整 cache key。
3. 缓存对象只保存 status、公开 body、ETag/content metadata 和 soft/hard expiry，不保存 `Access-Control-Allow-Origin`、`Set-Cookie`、viewer-specific `Vary` 或 request ID。每次响应按当前请求重新生成 CORS/request headers。
4. 自动 CDN/Cache Rule 不得在 Worker 之前或之外缓存 API response。MVP 网络响应可使用 `no-store`，由 Worker 内部 Cache API 降低 D1 读取；若以后启用外层 CDN cache，必须先有真实跨 Origin/credential partition evidence。
5. Cloudflare Cache API 是 POP-local，`cache.put()/match()` 不原生实现 `stale-while-revalidate`。需要 SWR 时在 body metadata 手工实现 soft expiry + single-flight/bounded `waitUntil` refresh；否则只使用 hard TTL，不能把 HTTP header 当作 Cache API 行为。
6. 没有全局可靠 purge 时，不建立依赖立即 purge 的正确性；版本化 key 和 hard TTL 是最终收敛机制。

上线前通过真实命中率、跨 POP/Origin 合成探测、更新可见性和 [17-security-verification-plan.md](./17-security-verification-plan.md) 的 SEC-CACHE 矩阵调参。

## 9. 扩容路径

### 9.1 初始容量模型

MVP 验证目标：100 个站点、100 万条评论、100 RPS 公开读、10 RPS 聚合写，外加 10 倍短突发。该数字用于压测，不代表 D1 固定上限。

### 9.2 扩容顺序

1. 修正索引、rows-read、payload 和缓存命中。
2. 开启 D1 read replication，并传递 session bookmark。
3. 将重型处理移至 jobs Worker，调整 Queue batch/concurrency。
4. 按站点把 data 分配到更多 D1 shard。
5. 对单个极热站点引入站点专属 shard；确需串行协调/实时连接时再引入 Durable Object。
6. 长期分析数据通过事件导出到 R2，而不是在评论主库做无限扫描。

## 10. 架构不变量

- 业务模块不能直接从请求读取 shard binding 名。
- 任何数据仓储调用必须显式传入 `SiteScope`。
- 公共 `siteKey`、CORS 和 Turnstile 都不是管理员鉴权。
- Public DTO 和 shared cache 必须是无 credential 的 published 投影；私有 overlay 永不降级为公共响应。
- 用户提供的 URL、Markdown、模板变量、provider response 全部不可信。
- 用户可影响的 URL 只能通过 typed egress policy；只在保存时解析 DNS 不是 DNS rebinding 防护。
- 请求级状态不保存在 Worker 模块全局变量。
- 每个 Promise 必须 await、return、明确 void，或交给 `ctx.waitUntil()`。
- 大/未知响应必须流式处理。
- 外部副作用必须可幂等重放并可观测。
- 昂贵外部调用、对象 reservation 和 notification fan-out 在执行前取得持久 usage reservation；Rate Limit binding/metrics 不承担 hard budget 正确性。
- 导入、恢复、backfill、重渲染和审核规则重跑默认禁止历史通知。
- 任何 kill switch 必须有 deployment/provider/site 作用域、reason、owner、expiry、审计和恢复测试。

## 11. 主要替代方案

| 方案 | 结论 | 原因 |
| --- | --- | --- |
| 单一 D1 永久承载全部数据 | 不采用 | 单库容量与写入热点最终成为硬边界 |
| 每站点一个 D1 | 暂不采用 | 路由和 binding 运维复杂；先用可控 shard 数量 |
| 评论正文全部放 R2 | 不采用 | N+1、搜索困难、跨存储一致性差 |
| 通知直接 `ctx.waitUntil()` 且无 outbox | 不采用 | commit 后进程终止会永久丢事件 |
| SDK 只提供 iframe | 不采用 | 样式、SEO、宿主集成和可访问性受限 |
| SDK 只提供 Shadow DOM | 不采用 | 无法满足完整样式和标记自定义 |
| 任意嵌入站点直接使用 Better Auth Cookie | 不采用 | 第三方 Cookie/ITP 不可靠 |
| LLM 同步决定所有评论 | 不采用 | 延迟、成本、供应商故障和误判不可控 |

## 12. 安全、egress 与预算边界

### 12.1 Policy enforcement points

```text
request edge
  -> site and active-origin resolution
  -> public-or-private cache classifier
  -> credential verification and SiteScope
  -> operation RBAC and strict DTO schema
  -> velocity challenge and usage reservation
  -> domain use case
  -> outbox and bounded egress
```

分类发生在 cache/auth 之前的最小逻辑只能读取 method、route group、credential header presence 和 Origin，不解析/信任 token payload。只要请求含任一 credential/consistency hint，即使 token 最终无效，也不能尝试 public shared cache 作为“降级”。

### 12.2 Budget plane

Control D1 保存部署/provider/site policy 和低频 aggregate；data shard 保存 site/actor/operation 的 `usage_reservations` 与结算。高并发热点需要严格全局上限时，以 budget key 分片 Durable Object；不使用 D1 单热行承接所有请求。预算耗尽的 fail mode 按资源区分：AI 转规则 + pending、外部通知停止但保留 inbox/outbox、上传在接收 bytes 前拒绝、import/search 保存 cursor 后暂停。

### 12.3 Trust & Safety plane

Report/appeal、site trust、actor restriction、sensitive evidence 和 platform security event 是独立领域状态，不塞进 `comments.status_reason` 或普通 audit JSON。站点管理员管理社区 policy，但不能覆盖部署级私网 egress、主动文件类型、outbound reputation、recipient hard cap、数据区域或 site suspension。

### 12.4 Recovery safety

恢复流量的先决条件是 control/data schema、tenant routing、deletion/suppression ledger、outbound state 和 audit checkpoint 全部验证。旧备份中的 `queued/sending` delivery 不直接重新排队；先 reconcile provider result 或人工批准。详细流程见 [16-privacy-compliance-and-incident-response.md](./16-privacy-compliance-and-incident-response.md)。
