# API 与事件契约

## 1. 契约原则

- 外部 HTTP API 以 OpenAPI 3.1 为唯一机器可读契约。
- Zod schema 同时驱动运行时校验、OpenAPI 和 TypeScript DTO，避免三份手写类型漂移。
- API base path 为 `/v1`；Better Auth handler 挂载在 `/v1/auth/*`。
- JSON 字段使用 `camelCase`；时间为 RFC 3339 UTC；ID 是 opaque string。
- 不返回 Drizzle row、D1 metadata、R2 key、provider secret 或内部 shard ID。
- 所有 mutation 支持 request ID；创建和高风险重试操作支持 idempotency key。
- breaking change 只进入新 major path；同一 major 内新增字段必须可忽略。

## 2. Endpoint 分组

### 2.1 公开读取

| Method | Path | 说明 |
| --- | --- | --- |
| GET | `/v1/sites/{siteKey}/bootstrap` | 仅公开配置、page、published 首屏线程；不含 viewer/pending/capability |
| GET | `/v1/sites/{siteKey}/pages/resolve` | 根据 pageKey 解析/读取页面 |
| GET | `/v1/sites/{siteKey}/comments` | root thread 游标分页 |
| GET | `/v1/sites/{siteKey}/comments/{commentId}` | 单评论和必要祖先定位 |
| GET | `/v1/sites/{siteKey}/comments/{commentId}/replies` | 某 root/parent 的回复分页 |
| GET | `/v1/sites/{siteKey}/stats` | 一个或多个 pageKey 的公开统计 |

`bootstrap` 是默认首屏入口；其他接口用于增量分页、定位和自定义 headless UI。

### 2.2 评论与交互

| Method | Path | 说明 |
| --- | --- | --- |
| POST | `/v1/sites/{siteKey}/comments` | 创建评论/回复 |
| PATCH | `/v1/sites/{siteKey}/comments/{commentId}` | 所有者编辑 |
| DELETE | `/v1/sites/{siteKey}/comments/{commentId}` | 所有者软删除 |
| PUT | `/v1/sites/{siteKey}/comments/{commentId}/vote` | 设置 `up/down` |
| DELETE | `/v1/sites/{siteKey}/comments/{commentId}/vote` | 撤销投票 |
| PUT | `/v1/sites/{siteKey}/pages/{pageId}/vote` | 页面投票 |
| POST | `/v1/sites/{siteKey}/pages/{pageId}/views` | 记录一次页面浏览 |
| POST | `/v1/sites/{siteKey}/reports` | 举报 comment/asset/site；匿名或登录，幂等、限流和隐私保护 |
| POST | `/v1/sites/{siteKey}/appeals` | 对本人 comment/actor enforcement 发起申诉 |

### 2.3 上传

| Method | Path | 说明 |
| --- | --- | --- |
| POST | `/v1/sites/{siteKey}/uploads` | 创建 reservation，返回受限上传 URL/参数 |
| POST | `/v1/sites/{siteKey}/uploads/{uploadId}/finalize` | 校验对象并返回 asset token |
| DELETE | `/v1/sites/{siteKey}/uploads/{uploadId}` | 放弃未关联上传 |
| GET | `/a/{signedAssetPath}` | Asset Worker 分发对象 |

asset token 只可在同站点、同 actor、过期前用于一次评论关联。

### 2.4 嵌入式身份

| Method | Path | 说明 |
| --- | --- | --- |
| GET/POST | `/v1/auth/*` | Better Auth endpoints |
| GET | `/v1/embed-auth/start` | 校验 site/origin/state/PKCE 并进入 OAuth |
| GET | `/v1/embed-auth/complete` | 生成一次性交换码并向 opener 回传 |
| POST | `/v1/embed-auth/exchange` | code + verifier 换站点作用域 token |
| POST | `/v1/embed-auth/refresh` | 轮换嵌入式 session credential |
| POST | `/v1/embed-auth/logout` | 撤销当前嵌入式 credential |
| POST | `/v1/guest-sessions` | 获取/轮换站点来源受限的 guest token |

`start`/`complete` 页面必须设置禁止缓存、严格 CSP、`frame-ancestors 'none'` 和精确的 opener origin。

### 2.5 当前用户、私有 overlay 与站内通知

| Method | Path | 说明 |
| --- | --- | --- |
| GET | `/v1/sites/{siteKey}/viewer` | 当前 viewer、能力和可选 page-scoped 作者 pending overlay |
| PATCH | `/v1/sites/{siteKey}/viewer/profile` | 更新该站点展示资料 |
| GET | `/v1/sites/{siteKey}/viewer/notifications` | 该站点未读/历史通知分页 |
| POST | `/v1/sites/{siteKey}/viewer/notifications/read` | 批量标记已读 |
| GET/PATCH | `/v1/sites/{siteKey}/viewer/preferences` | 该站点通知偏好 |
| GET | `/v1/sites/{siteKey}/viewer/privacy-requests/{requestId}` | 查看本人 DSR 状态/短期导出 |

上述 endpoint 必须有 guest/embed credential，全部返回 `Cache-Control: private, no-store`，并且不读写 public body cache。无 token 的匿名 UI 不调用 viewer endpoint。

### 2.6 管理 API

管理 API 使用内部不可猜的 `siteId`，且每个 endpoint 服务端校验 membership：

| 分组 | 示例路径 |
| --- | --- |
| 站点 | `/v1/admin/sites`, `/v1/admin/sites/{siteId}` |
| 来源/密钥 | `/origins`, `/keys/rotate` |
| 评论/审核 | `/comments`, `/comments/bulk`, `/moderation/queue` |
| 页面 | `/pages`, `/pages/{pageId}/merge`, `/lock` |
| 成员 | `/members`, `/members/{userId}` |
| 集成 | `/providers`, `/providers/{id}/test` |
| 投递 | `/notification-deliveries`, `/retry` |
| 导入导出 | `/imports`, `/exports` |
| 审计 | `/audit-logs` |
| 举报/申诉 | `/reports`, `/appeals`, `/enforcements` |
| Privacy | `/privacy-requests`, `/retention`, `/legal-holds` |
| Trust & Safety | `/trust-state`, `/kill-switches`, `/security-events` |
| 运行状态 | `/health/queues`, `/health/storage` |

批量操作上限默认 100 项；大批量通过异步 job，并返回 job ID。

## 3. Public bootstrap 与 private viewer overlay

### 3.1 Public bootstrap

请求不需要也不应携带 credential：

```http
GET /v1/sites/pk_example/bootstrap?pageKey=%2Fposts%2Fhello&pageTitle=Hello&sort=newest
Origin: https://blog.example.com
If-None-Match: "..."
```

响应结构：

```ts
interface PublicBootstrapResponse {
  site: {
    key: string;
    name: string;
    locale: string;
    configVersion: number;
    features: PublicFeatureFlags;
    theme: PublicThemeTokens;
    challenge?: { provider: 'turnstile'; siteKey: string; mode: string };
  };
  page: PagePublic;
  threads: ThreadPage;
  serverTime: string;
}
```

- `pageTitle`/canonical URL 是建议值，服务器验证后异步/有条件更新。
- `threads` 只包含 `published` comment/tombstone 的公共投影；不能因 header、Cookie、IP 或作者身份改变。
- 未创建页面可在允许策略下返回 ephemeral page description；第一次合法写入时创建。
- ETag 只代表 public representation，至少绑定 site/page、query/filter、API/renderer、config/content version。
- Worker 先校验当前 Origin/站点状态，再查询内部 public body cache；cache object 不保存 ACAO、Cookie、request ID 等请求相关 header。
- MVP 默认外层响应不由自动 CDN 绕过 Worker缓存。Cache API 是 POP-local 且不原生支持 SWR；soft expiry 需显式实现并测试。

若 public bootstrap 意外携带 `Authorization`、Cookie、`Blua-Guest-Token` 或 `Blua-Consistency-Token`，响应 body 仍只能是上述 public projection，但整个请求走 uncached/private-classified path并返回 `private, no-store`；不能把无效 token 当作降级命中 shared cache 的理由。

### 3.2 Viewer overlay

```http
GET /v1/sites/pk_example/viewer?pageKey=%2Fposts%2Fhello&includePending=true
Origin: https://blog.example.com
Authorization: Bearer <redacted>
Blua-Consistency-Token: optional-opaque-value
```

```ts
interface ViewerOverlayResponse {
  viewer: ViewerPublic;
  capabilities: Record<string, boolean>;
  commentActions: Record<string, Array<'edit' | 'delete' | 'vote' | 'report'>>;
  authorPending?: ThreadPage;
  notifications?: { unreadCount: number };
  serverTime: string;
}
```

- `includePending` 只返回当前 actor 对指定 page 有权查看的自身 pending，仍逐 comment/site/actor 授权。
- `viewer` 不返回邮箱、OAuth account、notification target、管理角色细节或 token claims。
- SDK 并发加载 public bootstrap 与 overlay，再按 ID 合并；overlay 不能把 pending 注入公共 normalized cache。
- consistency token 仅影响本次 private D1 session/read，不是权限凭据，也不能改变 public ETag。

## 4. 创建评论契约

```ts
interface CreateCommentRequest {
  page: {
    key: string;
    title?: string;
    canonicalUrl?: string;
  };
  parentId?: string;
  replyToId?: string;
  content: { format: 'markdown'; value: string };
  author?: {
    displayName: string;
    email?: string;
    websiteUrl?: string;
  };
  assetTokens?: string[];
  challenge?: {
    provider: 'turnstile';
    token: string;
    action: 'comment-create';
  };
  client: {
    sdkVersion: string;
    locale?: string;
    timeToSubmitMs?: number;
    honeypot?: string;
  };
}
```

请求 headers：

- `Origin`：浏览器 mutation 必需。
- `Idempotency-Key`：UUID，必需。
- `Authorization: Bearer ...` 或 `Blua-Guest-Token`：二选一；站点允许无 token 时 API 可先创建 guest session。
- `Content-Type: application/json`。

成功响应：

```ts
interface CreateCommentResponse {
  comment: CommentOwnerView;
  disposition: 'published' | 'pending';
  guestToken?: string;
  consistencyToken?: string;
  moderation: {
    reasons: string[];
    challengeRequiredNext?: boolean;
  };
}
```

- 正常创建返回 `201`；idempotent replay 返回原 `201` body，并加 `Idempotency-Replayed: true`。
- mutation response（包括 idempotent replay）全部 `private, no-store`；`CommentOwnerView` 是本次 actor 的私有投影，不能写入 public entity/cache。
- pending 仍返回 `201`，不是错误；公开列表中仅作者和管理员可按能力看到。
- pending 不出现在 public bootstrap/list；作者只从 private viewer overlay/owner endpoint 看到。
- 确定性拒绝返回 problem response，不创建公开评论；是否留最小 abuse record 由隐私策略决定。

## 5. 公共 DTO 规则

`CommentPublic`：

- 包含 ID、thread relation、author display snapshot、safe HTML、时间、公开状态投影、计数和对所有匿名 viewer 相同的 public actions（例如 report）。
- 不包含 `sourceMarkdown`，除非当前 viewer 有编辑权限；此时通过单独 owner endpoint 返回。
- 不包含邮箱、IP/hash、provider trace、内部 reason detail、shard ID。
- `safeHtml` 仍应被 SDK 当作服务端可信域输出，只注入 Blua 自己控制的容器；第三方 headless 使用者应遵循相同规则。
- `edit/delete/vote-state/author-pending` 等 viewer-specific 投影只存在于 `ViewerOverlayResponse`，不能出现在 public DTO/cache。

删除 comment 返回 tombstone DTO，避免回复树断裂。

`CommentOwnerView` 复用公开 comment 的线程/渲染字段，但可包含当前 actor 自己的 `pending` 状态、owner actions 和编辑所需 source/version。它只出现在 mutation、owner endpoint 或 viewer overlay，必须逐资源授权并 `private, no-store`；不能被转换为 public DTO 前遗漏状态过滤。

## 6. 鉴权模式

| 模式 | 用途 | 载体 | 生命周期 |
| --- | --- | --- | --- |
| Public | 评论读取、统计 | 无 secret，siteKey | 不适用 |
| Guest | 访客创建/编辑/投票 | origin/site-bound opaque token | 可配置，默认 30 天并轮换 |
| Embed user | 社交登录评论者 | site/origin-scoped bearer + rotating credential | access 15 分钟，session 可配置 |
| Admin | Svelte 管理端 | Better Auth HttpOnly Cookie | Better Auth session policy |
| Service | SSR mutation/import automation | site-scoped secret/JWT | 明确 scopes、可撤销 |
| Internal | Worker Service Binding | runtime binding + internal assertion | 单请求 |

`siteKey`、CORS、Turnstile token、D1 bookmark 都不是鉴权凭据。

## 7. CORS 与 CSRF

| 请求 | Origin 策略 | Credential 策略 |
| --- | --- | --- |
| 公开 GET | 已配置来源或无 Origin 的公开 server read | 不使用 Cookie |
| 公共 mutation | 必须精确匹配 active site origin | bearer/guest token，不用跨站 Cookie |
| Better Auth browser routes | Better Auth trusted origins + 独立 CORS | first-party Cookie、CSRF/state |
| Admin | admin 同源 | SameSite=Lax Cookie + CSRF protections |
| Service Binding | 不信任外部 Origin | 内部调用上下文 |

响应只回显经过匹配的请求 Origin，绝不同时设置任意 `*` 和 credentials。预检缓存时间可配置，但来源禁用/轮换要考虑最大缓存窗。

Origin/CORS 执行顺序：

1. 解析 canonical site 和当前 `site_origins` policy；浏览器 Origin 必须在 active allowlist。
2. 将 credential/header presence 分类为 public 或 private；含 credential/consistency hint 直接跳过 shared cache。
3. 仅 public path 查询内部 body cache；命中后为当前请求重新生成 ACAO/request ID/security headers。
4. 自动 CDN/Cache Rule 不得在 Worker 之前返回旧 response。CORS 保护浏览器读取，不能替代 token/RBAC/site scope。

## 8. 错误格式

使用 `application/problem+json`：

```json
{
  "type": "https://docs.blua.dev/problems/comment-rate-limited",
  "title": "Comment rate limit exceeded",
  "status": 429,
  "code": "comment_rate_limited",
  "detail": "Please wait before posting again.",
  "instance": "/v1/sites/pk_x/comments",
  "requestId": "req_...",
  "retryAfter": 30,
  "fields": []
}
```

规则：

- `code` 稳定，文案可本地化。
- 生产 `detail` 不包含堆栈、SQL、secret、provider body 或用户隐私。
- 验证错误返回字段 path 和稳定 reason，不回显未清洗大输入。
- 认证错误避免邮箱/账号枚举。

核心错误码至少包括：

`site_not_found`、`site_restricted`、`origin_not_allowed`、`page_locked`、`comments_disabled`、`validation_failed`、`challenge_required`、`challenge_failed`、`comment_pending`、`comment_not_found`、`edit_window_expired`、`forbidden`、`fresh_auth_required`、`second_approval_required`、`idempotency_conflict`、`rate_limited`、`budget_exhausted`、`fanout_limited`、`provider_unavailable`、`version_conflict`、`report_duplicate`、`appeal_not_allowed`、`privacy_request_pending`。

## 9. Cursor、排序与一致性

- cursor 是 base64url 编码并签名的版本化结构：sort、最后一行排序值、ID、filter hash、expiry。
- 客户端不得构造 cursor；filter 改变时旧 cursor 返回 `cursor_mismatch`。
- 默认有效期 24 小时，过期后客户端从首页重载。
- 最新排序使用 `(createdAt DESC, id DESC)`；最早排序相反。
- pinned rows 只在第一页单独返回，避免翻页重复。
- mutation 返回可选 `Blua-Consistency-Token`，SDK 在后续短期读取带回；API 映射到对应 shard 的 D1 session bookmark。

## 10. 幂等与并发

### 10.1 幂等

- 创建评论、上传 finalize、批量审核、导入创建和通知测试发送使用 `Idempotency-Key`。
- scope 为 site + actor + operation；保留默认 24 小时。
- request body 使用规范 JSON hash；相同 key 不同 body 返回 409。
- 存储完整的小响应或 resource ID + 可重建响应。

### 10.2 乐观并发

- PATCH 请求带 `If-Match`/entity version。
- 版本不一致返回 `409 version_conflict` 和当前 version，不执行 silent last-write-wins。
- 批量命令逐项返回结果，不能因一项失败隐式回滚已成功的外部副作用。

## 11. 请求限制

初始默认值，必须按压测和产品策略调整：

| 项目 | 默认 |
| --- | --- |
| JSON body | 64 KiB |
| Markdown | 10,000 Unicode code points |
| display name | 80 code points |
| website URL | 2,048 bytes |
| comment links | 10 |
| assets/comment | 8 |
| mentions/comment | 最大 10；部署级可更低 |
| report detail | 2,000 code points |
| report target batch | 单个；批量举报不开放 |
| root page size | 默认 20，最大 100 |
| replies/root bootstrap | 默认 3，最大 20 |
| admin batch | 100 |

上传 body 不走 JSON Worker buffer；使用受限直传或流式 R2 binding。

## 12. 内部事件

### 12.1 Envelope

```ts
interface DomainEvent<T> {
  id: string;
  type: string;
  version: number;
  siteId: string;
  aggregate: { type: string; id: string };
  occurredAt: string;
  trace: { requestId?: string; causationId?: string; correlationId: string };
  data: T;
}
```

Queue message 只携带 envelope 和定位 ID，避免复制正文/邮箱。consumer 从正确 shard 读取最新、授权后的数据。

### 12.2 事件目录

| Event | 生产者 | 消费者 |
| --- | --- | --- |
| `comment.created.v1` | Comments | async moderation、notification planner、analytics |
| `comment.edited.v1` | Comments | re-moderation、search/notification policy |
| `comment.status-changed.v1` | Moderation/Admin | notification planner、counter reconciliation |
| `comment.deleted.v1` | Comments/Admin | notification cleanup、asset cleanup |
| `comment.voted.v1` | Comments | analytics/read model |
| `page.viewed.v1` | Pages | bucket aggregation |
| `asset.orphaned.v1` | Assets/Comments | cleanup |
| `notification.planned.v1` | Notifications | channel delivery |
| `site.config-changed.v1` | Tenancy | cache invalidation、provider health check |
| `user.profile-changed.v1` | Identity | site actor projection refresh |
| `report.created.v1` | Trust & Safety | triage、SLA、必要安全告警 |
| `enforcement.changed.v1` | Trust & Safety | visibility、actor/site restriction、notification suppression |
| `appeal.decided.v1` | Trust & Safety | 状态恢复、moderation feedback、指标 |
| `privacy.deletion-requested.v1` | Privacy | D1/R2/FTS/notification/provider deletion steps |
| `site.trust-changed.v1` | Platform Safety | budget/provider/route enforcement、管理员通知 |
| `security.event-raised.v1` | Security | 受限告警/incident correlation；payload 无正文/secret |

### 12.3 Event 兼容

- event type 名称包含 major version；小的可选字段不改 version。
- producer 在一次发布中至少兼容当前 consumer；部署顺序为 consumer-first、producer-second。
- consumer 遇到未知 major 不 ack，进入明确 DLQ/告警，不能静默丢弃。
- handler 使用 `(eventId, handlerName)` 唯一 processing record 或业务唯一 delivery key。
- import、restore、backfill、rerender 等事件 envelope 显式带 `suppressNotifications: true`；consumer 默认 fail safe，不因字段缺失发送历史通知。
- 每个源事件带最大派生消息/recipient/channel budget；consumer 在插入 delivery 前原子 reservation，不以 Queue message 数量估算精确用量。

## 13. OpenAPI 与 SDK 发布

CI 流程：

1. 从 route schema 生成确定性的 `openapi.json`。
2. lint OpenAPI，检查 operationId 唯一、错误响应、安全 scheme 和示例。
3. 对上一个发布版运行 breaking-change 检测。
4. 生成基础 transport types，但保留手写的高层 SDK API。
5. 在 local Worker 上运行生成 client contract suite。
6. SDK 发布说明列出最低服务端 API version 和弃用项。

服务端对已弃用字段至少保留两个 minor release 或 90 天，以较长者为准；安全问题可缩短但必须发布迁移说明。
