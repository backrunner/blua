# Blua 模块设计

## 1. Monorepo 结构

```text
blua/
├── apps/
│   ├── api-worker/          # Hono fetch Worker
│   ├── jobs-worker/         # Queue + scheduled Worker
│   ├── assets-worker/       # R2 upload/read gateway
│   ├── egress-worker/       # 条件部署：自定义 URL/远程媒体统一出网边界
│   ├── admin/               # SvelteKit 管理端
│   └── docs/                # 集成文档
├── packages/
│   ├── contracts/           # Zod schema、OpenAPI source、DTO、error codes
│   ├── domain/              # 纯业务实体、策略、use cases、ports
│   ├── db/                  # Drizzle schema、migration、repository adapters
│   ├── providers/           # auth/challenge/moderation/notification/asset adapters
│   ├── security/            # origin/URL/token/crypto/redaction 等纯安全原语
│   ├── sdk/                 # SSR-safe headless client
│   ├── embed/               # Web Component 与默认主题
│   ├── ssr/                 # preload 与 server rendering helper
│   ├── react/               # React adapter
│   ├── vue/                 # Vue adapter
│   ├── svelte/              # Svelte adapter
│   ├── email-templates/     # 纯 TS HTML/text 模板
│   ├── testing/             # fixture、test factories、contract harness
│   └── config/              # 共享 tsconfig/lint/build 配置
├── examples/
│   ├── vanilla/
│   ├── react-ssr/
│   ├── vue-ssr/
│   └── sveltekit/
├── migrations/
│   ├── control/
│   └── data/
└── tooling/
    ├── cli/
    ├── importers/
    └── scripts/
```

使用 pnpm workspace。Turborepo 只负责构建任务图和缓存，不承载业务约定。npm 包使用 Changesets 管理版本。

## 2. 依赖方向

```text
contracts ───────────────┐
                        ▼
domain (pure TS) ◀──── db/providers
     ▲                  ▲
     └──── api/jobs/assets apps

contracts ─────▶ sdk ─────▶ embed/ssr ─────▶ react/vue/svelte

admin ─────▶ contracts + generated admin client
```

规则：

- `domain` 不依赖 Hono、Drizzle、Cloudflare binding、Svelte 或供应商 SDK。
- `contracts` 不导入 server implementation；它可以被 Worker 和浏览器安全引用。
- `db` 实现 domain repository ports，不把 Drizzle row 暴露给上层。
- `providers` 实现外部接口，不在 provider 内决定业务状态。
- framework adapter 只依赖 `sdk`/`embed`/`ssr` 的公开 API，不能调用内部 store。
- `admin` 使用生成 client，不从 server 包复用不可序列化对象。

CI 使用依赖边界 lint 规则阻止反向依赖。

## 3. 服务端领域模块

### 3.1 Tenancy

职责：站点生命周期、允许来源、公开配置、成员与 shard 路由。

主要命令：

- `CreateSite`
- `UpdateSiteConfig`
- `RotateSiteKey`
- `AddAllowedOrigin`
- `AssignMember`
- `ResolveSiteContext`

输出的 `SiteContext` 是后续模块的必需输入：

```ts
interface SiteContext {
  siteId: string;
  siteKey: string;
  shardId: string;
  origin: string | null;
  configVersion: number;
  originPolicyVersion: number;
  trustState: 'unverified' | 'probation' | 'active' | 'restricted' | 'suspended';
  privacyProfileVersion: number;
  budgetPolicyVersion: number;
  policy: SitePolicy;
}
```

`origin` 为 `null` 只允许公开只读、内部 Service Binding 或有 site-scoped server credential 的请求。

### 3.2 Pages

职责：规范化 page key、页面元数据、锁定/归档、合并、统计和页面作者。

规则：

- `pageKey` 是站点提供的稳定业务键，不从 URL 任意拼接后直接使用。
- canonical URL 必须匹配站点允许来源，禁止 `javascript:`、`data:` 和站外跳转。
- 页面合并是显式任务，更新评论、投票、通知引用和旧 ID 映射。

### 3.3 Comments

职责：评论线程、创建/编辑/删除、revision、排序、投票、提及和 author-only filter。

核心 use cases：

- `ListThreads`
- `LocateComment`
- `CreateComment`
- `EditComment`
- `DeleteComment`
- `ModerateComment`
- `VoteComment`
- `PinComment`

`CreateComment` 编排 identity、moderation、renderer、repository 和 outbox，但不直接调用通知 provider。

### 3.4 Identity

职责：Better Auth 适配、viewer 解析、访客 capability、popup code exchange、账号 link 和站点角色。

身份类型：

```ts
type Actor =
  | { kind: 'user'; userId: string; sessionId?: string }
  | { kind: 'guest'; guestId: string; capability?: string }
  | { kind: 'service'; serviceId: string; scopes: string[] };
```

domain 只接收已经验证的 `Actor`，不解析 Cookie/JWT。

### 3.5 Content

职责：输入长度、Unicode 规范化、Markdown AST、链接/图片策略、HTML 清洗、摘要和 renderer version。

输出：

```ts
interface RenderedContent {
  sourceMarkdown: string;
  safeHtml: string;
  plainText: string;
  excerpt: string;
  links: NormalizedLink[];
  mentions: MentionRef[];
  rendererVersion: number;
}
```

Content 模块不访问数据库，也不根据 HTML 反向构造审核文本。

### 3.6 Assets

职责：上传 reservation、对象 key、类型检查、finalize、attachment relation 和 cleanup intent。

状态机：

```text
reserved -> uploaded -> verified -> attached
     └───────────────> rejected
uploaded/verified without attachment -> expired -> deleted
```

R2 adapter 只接受服务端生成的 object key。业务模块不暴露 bucket API。

### 3.7 Moderation

职责：信号收集、规则执行、provider 编排、score 校准、decision 和反馈。

核心类型：

```ts
type ModerationAction = 'publish' | 'pending' | 'reject' | 'spam';

interface ModerationDecision {
  action: ModerationAction;
  score: number;
  reasons: string[];
  policyVersion: number;
  traces: ProviderTrace[];
}
```

provider 只能返回标准化证据，最终 action 由 policy engine 决定。

### 3.8 Notifications

职责：根据领域事件和偏好生成收件人、模板和 delivery；provider 只负责发送。

分层：

```text
domain event -> NotificationPlanner -> NotificationDelivery
             -> TemplateRenderer    -> ProviderAdapter
```

planner 必须排除自回复、已退订、被屏蔽、未发布和重复状态翻转。

### 3.9 Administration

职责：管理查询模型、RBAC policy、批量命令、审计和安全配置变更。

管理查询可以有为 UI 优化的 read model，但写入仍调用对应领域 use case，禁止绕过规则直接 update 表。

### 3.10 Outbox 与 Jobs

职责：事件落库、派发、去重、重试、DLQ、scheduled maintenance。

job types 至少包括：

- `moderation.evaluate`
- `notification.plan`
- `notification.deliver`
- `asset.cleanup`
- `content.rerender`
- `import.execute`
- `export.execute`
- `outbox.drain`
- `retention.enforce`
- `usage.reconcile`
- `report.sla-escalate`
- `privacy.deletion-execute`
- `privacy.provider-delete`
- `audit.checkpoint`
- `audit.verify`
- `security.alert-dispatch`

每个 job schema 带 `version`，consumer 至少兼容当前和上一个版本。

### 3.11 Policy Enforcement

职责：在一个可测试的入口组合 deployment/site/page policy、actor/site trust、RBAC、privacy profile、feature state 和 kill switch，输出 allow/deny/obligations。它不解析 Cookie/JWT，也不直接访问 provider。

```ts
interface PolicyDecision {
  effect: 'allow' | 'deny';
  reason: string;
  obligations: Array<
    | { kind: 'fresh-session'; maxAgeSeconds: number }
    | { kind: 'second-approval' }
    | { kind: 'challenge'; action: string }
    | { kind: 'reserve-budget'; budgetKey: string; units: number }
    | { kind: 'audit'; sensitivity: string }
  >;
  policyVersions: Record<string, number>;
}
```

- HTTP、Queue、scheduled、import 和 admin batch 调用相同的 use-case policy；内部 job 不因“来自 Queue”自动获得跨站权限。
- resource scope 由验证后的 `SiteContext`/`Actor` 构造，输入 DTO 中出现的 `siteId/actorId/role/status` 不能覆盖。
- 高风险 deny 产生最小 security event，但不把完整攻击 payload 复制到日志。

### 3.12 Abuse Ledger 与 Trust & Safety

职责：velocity/usage reservation、actor/site trust、report、appeal、safety case、处置和 notification suppression。

主要 use cases：

- `EvaluateAbuseRisk`
- `ReserveUsage` / `SettleUsage`
- `CreateReport` / `TriageReport`
- `ApplyEnforcement` / `AppealEnforcement`
- `ChangeSiteTrustState`
- `ActivateKillSwitch`

用量 reservation 与业务幂等 key 绑定；过期 reservation 由 reconciliation job 回收。Report/appeal 是独立 aggregate，不将 reporter、敏感 evidence 或 reviewer note 塞进普通 comment metadata。平台级 site suspension、私网 egress 和 outbound reputation policy 不能被 site admin 覆盖。

### 3.13 Privacy Lifecycle

职责：processing inventory、retention、legal hold、DSR、删除计划、provider deletion 和 restore suppression。

`ExecuteDeletion` 生成 per-system steps，并通过 outbox/jobs 幂等执行 D1、R2、FTS、cache version、notifications、exports 和 provider 清理。`deletion_ledger` 是恢复覆盖集，不保存已删正文。恢复编排器必须在 public/outbound traffic 前调用 `ReapplySuppressions` 并通过 verification query。

Privacy 模块决定字段是否可进入 export/provider/log 的 typed policy；业务模块不能把任意 row 序列化为导出或 provider payload。

### 3.14 Security Events 与 Audit Integrity

职责：标准安全事件、append-only audit writer、序列/hash chain、周期签名 checkpoint、R2 sink 和 verifier。

- 业务 use case 显式写 audit；HTTP access log 不能替代业务 audit。
- audit writer 接受字段级摘要/ID，不接受 secret 和默认不接受正文。
- control/data shard 分别维护序列；checkpoint signing key 与 token/envelope key 分离。
- Bucket Lock 只作为指定保留期的覆盖/删除保护，界面和文档统一称 tamper-evident。
- `SecurityEventSink` 故障按事件级别处理：普通探测可降级计数，owner/key/export 等高风险 mutation 在无法写 audit 时 fail closed。

## 4. 核心 ports

```ts
interface CommentRepository {
  listThreads(scope: SiteScope, query: ThreadQuery): Promise<ThreadPage>;
  create(scope: SiteScope, input: NewCommentRecord): Promise<CreateResult>;
  changeStatus(scope: SiteScope, input: StatusChange): Promise<void>;
}

interface EventOutbox {
  append(scope: SiteScope, events: DomainEvent[]): OutboxStatement[];
}

interface ChallengeVerifier {
  verify(input: ChallengeInput, signal: AbortSignal): Promise<ChallengeResult>;
}

interface ModerationProvider {
  readonly name: string;
  evaluate(input: ModerationInput, signal: AbortSignal): Promise<ProviderEvidence>;
}

interface NotificationProvider {
  readonly channel: NotificationChannel;
  send(input: DeliveryInput, signal: AbortSignal): Promise<DeliveryResult>;
}

interface ObjectStore {
  put(key: ObjectKey, body: ReadableStream, metadata: ObjectMetadata): Promise<void>;
  get(key: ObjectKey, range?: ByteRange): Promise<StoredObject | null>;
  delete(key: ObjectKey): Promise<void>;
}

interface UsageBudget {
  reserve(scope: BudgetScope, estimate: UsageEstimate, idempotencyKey: string): Promise<Reservation>;
  settle(reservationId: string, actual: UsageActual): Promise<void>;
}

interface EgressBroker {
  fetch(request: ApprovedEgressRequest, signal: AbortSignal): Promise<BoundedEgressResponse>;
}

interface SecurityEventSink {
  append(event: SecurityEvent): Promise<void>;
}

interface PrivacyWorkflow {
  planDeletion(scope: SubjectScope, requestId: string): Promise<DeletionPlan>;
  verifyDeletion(planId: string): Promise<DeletionVerification>;
}
```

实际类型由 `contracts`/`domain` 定义；这里展示边界，不是可直接复制的最终签名。

## 5. HTTP 层

Hono 层仅负责：

1. request ID、日志上下文和安全 headers。
2. route/credential-presence 分类；先做当前 Origin/站点状态，再决定 public body cache 或 private path。
3. credential -> `Actor`，并构造不可由 DTO 覆盖的 `SiteScope`。
4. body/复杂度上限和 Zod strict schema 解析、错误映射。
5. 调用一个 use case；use case 执行 policy/usage obligations。
6. DTO allowlist、ETag、cache、CORS 和 consistency header；request-specific header 不写入 shared body cache。

路由 handler 不写 SQL、不直接调用 R2、不拼通知模板、不包含审核阈值。

中间件顺序固定：

```text
request-id -> error-boundary -> security-headers -> body-limit -> origin/site
-> public-or-private-cache-classifier -> auth -> rate/risk/budget -> validation
-> handler -> dto/cache/cors -> redacted-logging
```

Better Auth 路由在 CORS 配置之后注册，并拥有独立的 body/rate/CSRF 策略。

## 6. 数据访问层

- Control 和 data schema 分文件、分迁移目录、分 Drizzle client。
- repository 方法第一参数统一为 `ControlScope` 或 `SiteScope`。
- 所有 SQL 使用参数绑定；动态排序只从枚举映射到静态 SQL fragment。
- 多语句原子操作使用 D1 batch；不假设存在跨请求 interactive transaction。
- repository 返回 domain record/DTO，不返回 driver metadata。
- 查询使用 `EXPLAIN QUERY PLAN` fixture 防止关键路径全表扫描。

## 7. Provider 注册

Provider 在构建时注册，站点配置只选择已注册名称：

```ts
const registry = defineProviders({
  moderation: { rules, akismet, workersAi, openAiCompatible },
  email: { resend, smtp, cloudflareEmail },
  push: { discord, telegram, bark },
});
```

- 每个 provider 有独立 config schema、secret fields、timeout、retry classifier 和 health check。
- secret 字段通过 `SecretResolver` 解密后只在调用作用域中存在。
- 自定义 provider 通过源码包/构建配置加入，不从数据库加载代码。
- provider response 先验证 schema，再进入业务决策。
- provider adapter 只能调用固定 registry endpoint 或 `EgressBroker` 批准的 typed request；禁止散落 `fetch(config.url)`。
- 多租户 self-service 自定义 endpoint 在 DNS rebinding/实际连接目标验证通过前关闭；仅预解析 DNS 不算充分控制。

## 8. SDK 模块边界

### `@blua/sdk`

- API client、类型、缓存、actor token、comment store、commands、events。
- 不包含 DOM、CSS、框架和默认文案。
- import 时在 Node、Worker、浏览器均安全。

### `@blua/embed`

- `<blua-comments>`、默认 renderer、Shadow/Light DOM、interaction controller。
- 可选动态模块：composer preview、emoji、lightbox、KaTeX。

### `@blua/ssr`

- server fetch、safe serialization、Declarative Shadow DOM/静态 fallback 输出。
- 不携带管理 credential 到浏览器。

### Framework adapters

- 把 props、events、ref/action 和生命周期映射到 `embed`。
- 不复制评论状态机或请求实现。
- 包含对应框架的 SSR glue 和类型测试。

## 9. 管理端模块

```text
src/routes/(app)/[site]/...
src/lib/api/            # generated client + server proxy
src/lib/features/
  comments/
  moderation/
  pages/
  members/
  notifications/
  integrations/
  audit/
  reports-appeals/
  privacy-requests/
  security-events/
src/lib/ui/             # design-system primitives
```

- page server load 完成会话和权限检查。
- feature 目录拥有 query state、commands 和 UI；不建立全局万能 store。
- URL 保存筛选、排序和游标入口，刷新/分享后可复现。
- mutation 使用 progressive enhancement；成功后精确更新或 invalidation。

## 10. 横切能力

| 能力 | 所有者 |
| --- | --- |
| request/event/delivery ID | platform/logging module |
| 时间和 ID | `Clock`、`IdGenerator` ports |
| 配置 | typed config loader + provider schemas |
| 秘密 | secret resolver/envelope crypto |
| 审计 | audit writer，由 use case 显式调用 |
| 授权/policy obligations | policy enforcement module，不由 route/UI 推断 |
| 精确预算 | usage reservation ledger；热点严格上限可使用按 key 分片 DO |
| 出网 | typed egress broker + provider registry + response cap |
| 隐私字段/删除 | privacy inventory + deletion workflow |
| 安全事件连续性 | security event sink + audit checkpoint verifier |
| 指标 | metrics port，业务输出低基数标签 |
| feature flags | config/flag adapter，不散落环境变量判断 |
| 错误 | domain error -> RFC 9457 problem response mapping |

## 11. 模块验收规则

- domain 单元测试无需 Cloudflare runtime 即可运行。
- db adapter 使用真实 local D1 做 integration test。
- provider 使用官方 sandbox/test key 或录制的契约 fixture，不 mock 自己的 adapter。
- API contract test 从 OpenAPI 生成请求并校验真实 Worker response。
- 每个 route/repository/job 加入跨站/角色/mass-assignment 矩阵，未登记即失败。
- shared cache 测试覆盖 Origin、credential presence、viewer/pending、ETag/304 和所有 version key 维度。
- provider/URL 测试覆盖 redirect、DNS rebinding、response bomb、预算和 secret redaction；无法证明目标控制的功能保持禁用。
- 删除测试从旧备份恢复并先重放 deletion/suppression，验证 public/search/asset/export/notification 全路径。
- SDK 和 framework adapters 共享同一 behavior suite。
- 禁止使用内部深路径 import；发布包只通过 `exports` 暴露 API。
