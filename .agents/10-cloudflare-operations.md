# Cloudflare 基础设施、运维与性能

## 1. 资源拓扑

每个环境（preview 可按需、staging、production）使用独立资源，禁止 staging 与 production 共用 D1、R2、Queue、Turnstile secret 或 Better Auth secret。

| 资源 | 建议名称 | 绑定/用途 |
| --- | --- | --- |
| Worker | `blua-api-{env}` | 公共/管理/auth API |
| Worker | `blua-jobs-{env}` | Queue、scheduled jobs |
| Worker | `blua-assets-{env}` | R2 upload/read gateway |
| Worker | `blua-egress-{env}`（条件） | 自定义 URL/远程媒体的统一受控出网 |
| Worker | `blua-admin-{env}` | SvelteKit admin |
| D1 | `blua-control-{env}` | auth、site、membership、routing |
| D1 | `blua-data-00-{env}` | 初始评论 data shard |
| R2 | `blua-assets-{env}` | 评论附件/头像，默认私有 |
| R2 | `blua-private-{env}` | 导入导出、备份、诊断归档 |
| R2 | `blua-audit-{env}` | 签名 audit checkpoint/recovery overlay；独立权限/Bucket Lock |
| Queue | `blua-events-{env}` | 审核、planner、aggregate |
| Queue | `blua-deliveries-{env}` | 外部通知投递 |
| Queue | `blua-email-lifecycle-{env}` | Cloudflare Email domain event subscription；受限 PII ingress |
| Queue | `blua-events-dlq-{env}` | event DLQ |
| Queue | `blua-deliveries-dlq-{env}` | delivery DLQ |
| Queue | `blua-email-lifecycle-dlq-{env}` | 邮件 lifecycle poison event；同等受限/短保留 |
| Service Binding | `API` | admin -> api；必要内部 worker 调用 |
| Rate Limit Binding/WAF | 按环境 | 粗粒度 abuse 防护 |
| Durable Object（按需） | `blua-budgets-{env}` | 跨 shard 热点 provider/deployment strict budget，不作默认 session store |
| Turnstile | 每环境/站点 | challenge widget |
| Email Binding | jobs `EMAIL` | Cloudflare Email Service provider |

新增 data shard 采用固定格式 `DATA_00`、`DATA_01` 等 binding，并由生成的类型化 registry 映射。业务代码不得动态读取任意 env 属性。

## 2. Wrangler 配置规则

- 使用 `wrangler.jsonc`，不在配置中写 secret。
- 新项目把 `compatibility_date` 设为实际创建日期；每月至少评估一次更新，不长期冻结。
- 开启 `nodejs_compat`，同时优先使用 Web Platform API。
- bindings 修改后运行 `wrangler types`，`Env` 必须使用生成类型，禁止手写漂移接口。
- 为每个 Worker 显式配置 routes、bindings、queues、triggers、observability 和 CPU limits。
- production/staging 使用不同 config values 和 resource IDs；环境配置不能靠运行时字符串前缀猜测。
- 每个 Worker 只绑定职责需要的资源：assets 不持有 Better Auth/provider secret，egress 不持有管理 session，admin 不直接绑定 D1/R2/Queue。
- `send_email` 只绑定 jobs Worker。production 使用 `allowed_sender_addresses` 固定平台批准 sender；staging/local remote 使用 `allowed_destination_addresses` 固定测试 recipient，不能用应用层校验替代 binding 防线。
- local email 默认 simulator/sink；`remote: true` 会真实外发，必须由显式环境开关启用。能真实发送的 non-production 与 production 不共用 Email Service account/suppression 边界；无法隔离 account 时只允许 verified test destinations并禁止一般 recipient。

## 3. Worker 最佳实践

### 3.1 请求生命周期

- module global 只放不可变 schema、已编译 regex、provider registry 等纯数据。
- 不在 global scope 发起 fetch、D1/R2 操作或保存请求/user 状态。
- 每个 Promise await/return/`ctx.waitUntil()`，启用 no-floating-promises lint。
- `ctx.waitUntil()` 只做短的 best-effort outbox dispatch/metrics；可靠任务以 outbox/Queue 为准。
- 不使用 `passThroughOnException()` 隐藏错误；顶层 error boundary 返回 problem response。
- 外部 fetch 全部带 AbortSignal、timeout、response size/schema 验证。
- 用户可影响的 destination 只能经 typed egress policy；固定 provider endpoint 与自定义 URL 分开。保存时 DNS 预检不能单独防 rebinding，无法约束实际目标时关闭自定义 endpoint。
- 服务间使用 Service Binding，不绕公网 API 和额外 bearer secret。

### 3.2 流式与内存

- 上传从 Request body 流式写入 R2，只缓冲类型识别所需的小前缀。
- R2/导出下载直接返回 stream 和 range/ETag；不把完整对象变成 string/ArrayBuffer。
- 导入按 JSONL chunk 流式解析和 batch，禁止一次加载整个站点导出。
- 邮件附件默认不支持评论通知；未来启用时使用低于 Email Service 当前 5 MiB 一般消息上限的产品 hard cap（verified destination 的 25 MiB 特例不作为产品预算），并受 Worker 内存、类型和数量限制。
- 所有 body 在读取前验证 Content-Length（有时缺失，仍需流中限制）。

### 3.3 Binding 优先

Worker 内访问 D1、R2、Queue、Email 使用 binding，不调用 Cloudflare control-plane REST API。REST API 只用于管理员明确触发的资源 provisioning/诊断任务，并与普通请求隔离。

## 4. D1 运维与性能

### 4.1 当前平台事实

截至 2026-08-01，Cloudflare 官方文档列出 D1 单库上限为 Paid 10 GB、Free 500 MB，并明确建议按 tenant/entity 横向拆分。具体数字在实施时必须重新核对。

Blua 不把“增加单库上限”作为扩容方案。容量告警在预计到达阈值前触发 shard 规划。

### 4.2 查询规范

- 所有查询参数绑定。
- 评论列表只用 keyset cursor，不用深 `OFFSET`。
- 只选择 DTO 需要列；管理详情另行查询大字段。
- root 和 replies 分两次批量查询，禁止 N+1。
- 写入 comment/revision/counter/outbox/idempotency 使用 D1 atomic batch。
- 对 `(site,page,status,sort,id)` 建覆盖索引并保存 query plan fixture。
- 搜索用 FTS5，结果再 join/校验站点和状态。
- 监控 `rows_read/rows_written`，防止看似低延迟但高成本的扫描。

### 4.3 Read replication

- 开启 replication 后，必须使用 D1 Sessions API，否则查询仍只走 primary。
- 普通 public read：`first-unconstrained`。
- 管理/写后读：client consistency bookmark 或 `first-primary`。
- response 记录是否由 primary/region 提供，用于验证收益，不向普通用户暴露内部拓扑。
- Drizzle 如何包装 session binding 在 M0 spike 验证；若 adapter 不完整支持，repository 可对需要 session 的查询使用 typed D1 prepared statements，不做不安全 cast。

### 4.4 Shard 告警

按库监控：

- 存储占用与增长趋势。
- 写 QPS/排队、p95/p99 查询时间。
- 每 endpoint rows read/write。
- 热站点占总写入比例。
- FTS/索引尺寸、outbox backlog。

达到预设容量百分比或热点阈值时，先为新站点启用新 shard；已有站点迁移使用维护窗口和校验流程。

## 5. R2 运维

- assets 和 private bucket 分离；前者也默认不开放 `r2.dev`。
- 所有公开读取通过 asset custom domain/Worker，统一权限、headers、CORS 和日志。
- R2 binding 操作本身强一致；HTTP cache 上的旧对象通过内容寻址避免覆盖问题。
- metadata 保存 media type、hash、尺寸；用户文件名只能作为安全 Content-Disposition metadata。
- `tmp/`、失败 imports、过期 exports 使用生命周期/定时任务清理，并有 orphan reconciliation。
- upload reservation 限制 site、actor、size、media type、expiry；签名/opaque URL 一次或有限次使用。
- asset Worker 支持 HEAD、GET、Range、If-None-Match；不对私有导出开放公共 cache。
- 每月运行 D1 asset references 与 R2 object manifest 的抽样一致性检查。
- upload 先写不可公开 quarantine，完成 decoder/pixel/frame/metadata strip/transform 后才标记公开；默认拒绝 SVG/HTML/XML/PDF/压缩包等主动/容器格式。
- restricted safety evidence、quarantine、原图、private export、backup 和 audit checkpoint 不共用公共 asset route或浏览器可猜 URL。
- audit checkpoint/备份摘要 bucket 使用独立 IAM 和 R2 Bucket Lock 保留规则；定期验证 lock配置和到期行为。Bucket Lock 能阻止指定期间覆盖/删除，不替代签名、独立 sink/权限，也不宣称绝对不可篡改。

## 6. Queues

Cloudflare Queues 默认至少一次投递，因此 consumer 设计基线为 duplicate-safe。

- events 和 deliveries 分队列，避免慢 provider 消耗审核吞吐。
- payload 采用 JSON，便于 dashboard/pull 诊断；不传正文/secret。
- 每条 message 独立 try/catch，明确 ack/retry。
- batch size 按下游能力设置：D1 聚合可较大，第三方通知较小。
- retry 采用错误分类和 backoff；permanent error 写业务状态后 ack。
- 配置有限 max retries 和 DLQ；DLQ 必须有 consumer/告警，不能成为无人查看的存储。
- Queue message ID 不能单独作为业务幂等 ID；使用 outbox event/delivery ID。
- 监控 enqueue rate、delivery rate、oldest age、retry、DLQ、consumer CPU。
- 每个源 event 有最大派生 message/recipient/delivery 数；Queue 重试不重新取得新的无限预算，沿用逻辑 reservation/dedupe key。
- import/restore/backfill/rerender envelope默认 suppress historical notifications；consumer收到未知来源/缺失字段 fail closed。

## 7. Scheduled jobs

| 频率起点 | 任务 |
| --- | --- |
| 每分钟 | outbox drain、stuck sending lease recovery |
| 每 5 分钟 | notification retry due scan、provider circuit state |
| 每小时 | orphan upload 清理、view bucket rollup、queue reconciliation |
| 每日 | retention、过期 token/idempotency、storage usage aggregate |
| 每周 | asset reference 抽样、FTS/counter reconciliation |
| 每月 | dependency/compatibility date review、容量与成本回顾 |
| 每季度 | 完整恢复演练、key rotation 演练、incident game day |

实际 Cron 做 jitter/分片，避免所有站点在整点形成尖峰。长任务保存 cursor 并可恢复，单次 invocation 不试图完成全部数据。

## 8. 可观测性

### 8.1 Logging

Workers observability 开启并设置环境化 `head_sampling_rate`。日志是结构化 JSON：

```ts
interface LogContext {
  level: string;
  event: string;
  requestId?: string;
  correlationId?: string;
  eventId?: string;
  deliveryId?: string;
  siteHash?: string;
  route?: string;
  status?: number;
  latencyMs?: number;
  errorClass?: string;
}
```

禁止记录：Authorization/Cookie、guest token、Turnstile token/secret、正文、完整邮箱/IP、webhook URL、SMTP credentials、provider raw body。

Redaction 在 log event 构造时完成，不能依赖 dashboard 查询隐藏。Security event 使用 typed schema，只允许 IDs、标准 reason、policy/config version、计数和时间；任何 raw request/provider body 字段在 schema 层拒绝。

### 8.2 Metrics

低基数核心指标：

- request count/error/latency by route group/status。
- D1 query latency/rows by query name/shard。
- R2 put/get/error/bytes。
- comment dispositions、challenge rates、moderation decisions/provider latency/cost。
- outbox backlog age、Queue retry/DLQ。
- notification success/failure/latency by provider/channel。
- Email `provider_accepted` 与 `delivered/deferred/bounced/rejected/complained` 分开计数；没有 lifecycle receipt 的 provider 标为 outcome unavailable。
- SDK bootstrap payload、cache hit、server timing（匿名聚合）。
- public/private cache classification、credential bypass count、cross-origin synthetic probe、cache soft/hard expiry refresh。
- usage reservation reserve/deny/settle/expire、每 accepted comment 的 AI/R2/Queue/notification amplification。
- report queue age/time-to-safety、appeal overturn、site trust/suspension、moderator sensitive-view/bulk anomaly。
- deletion/retention overdue、audit sequence/digest verify、backup decrypt/restore suppression freshness。

高基数 site/user 不作为普通 metric label；需要时写 Analytics Engine 或采样日志。

### 8.3 Tracing

request ID 由边缘生成/验证，贯穿：HTTP -> D1 outbox -> Queue event -> notification delivery。外部 provider request 使用 correlation ID，但不把内部 secret 放入 headers。

### 8.4 Alerts

- API 5xx/error budget burn、p95/p99 突增。
- D1 error/rows-read/容量/primary latency。
- outbox oldest age、Queue oldest age、DLQ 新增。
- moderation pending 超 SLO、provider circuit open、AI budget 异常。
- notification failure/bounce、Email quota 接近上限。
- Cloudflare Email lifecycle Queue age/DLQ、event schema drift、未知 message ID、complaint/account suppression 阶跃和 production Email preview drift。
- R2 upload error/orphan 增长、备份失败。
- public cache 出现 credential/viewer/pending canary、Origin synthetic probe失败或自动 CDN绕过 Worker。
- 单站/单 provider cost/fan-out突增、reservation denial、site probation/complaint/outbound kill switch。
- audit sequence gap/digest mismatch/log量骤降、敏感 bulk/export/MFA recovery异常。
- DSR/retention/deletion step overdue，restore suppression/recovery overlay验证失败。

每个告警链接到对应 runbook，不只链接 dashboard。

### 8.5 Cloudflare Email observability

- 每个 sending domain 的 Email Sending event subscription 只指向 `blua-email-lifecycle-{env}`；consumer 以 `eventId` 去重、`messageId` 对账，在内存中丢弃 recipient、subject 和 SMTP response。该 Queue/DLQ 采用最短可行 retention、受限 consumer/IAM 和独立 PII canary 测试。
- 日常 dashboard/自动采集只使用 zone-level `emailSendingAdaptiveGroups` 的 date/status/sendingDomain/errorCause 等低基数聚合。禁止选择 `envelopeTo`；31 天 individual `emailSendingAdaptive` 只在批准的 break-glass 调查中用最小时间窗查询，结果不批量落库。
- production sending domain 的 Email preview 必须关闭；Cloudflare 当前会为新 domain 默认开启约 7 天 raw/HTML/text/header/attachment preview，因此 onboarding checklist 和 drift check 都要验证该状态。有受支持 API 时自动检查；否则以受审计的 dashboard evidence补足，不能臆造未公开的控制面接口。
- Email domain onboarding/removal、suppression 变更和 sending enable/disable 纳入 Cloudflare audit log review；Blua audit 保存 change reference/actor/time，不复制 suppression address。

## 9. SLO 与负载测试

### 9.1 SLO

| 服务 | SLI | 目标 |
| --- | --- | --- |
| Public read | 有效请求非 5xx | 99.9%/月 |
| Comment create | 有效请求成功持久化或明确 pending | 99.9%/月 |
| Public read latency | Worker end-to-end p95 | <= 300 ms 目标，按区域/缓存分层 |
| Create latency | 无同步 provider p95 | <= 500 ms |
| Notification | 首次尝试 <= 60s | >= 95% |
| Outbox | 未派发 age <= 5m | >= 99.9% |

### 9.2 压测场景

- 100 万评论数据集，页面评论分布使用长尾而非均匀。
- 首页/深分页/定位/搜索/多回复 thread。
- 90:10 读写、热页面突发、站点隔离并发。
- Turnstile/第三方 moderation 用延迟和故障注入。
- Queue 重复、积压后恢复和 provider 429。
- 10 MiB 附件流式上传/Range 读取（最终产品上限可更低）。
- admin 批量 100 项和大导出 resumable job。
- 多 POP/IP/IPv6/guest/site 绕过粗限流，验证持久 hard budget和 kill switch。
- public bootstrap/private viewer热 cache 交错；Origin、credential、ETag/304、renderer/config/content version全部分区。
- 最大 links/mentions/assets/recipients/channels及重复 event，测 Queue/notification/AI/R2放大系数。

报告必须包含数据规模、区域、plan、cache 状态、rows、CPU、payload 和成本估算，不能只给单一 RPS。

## 10. 环境与开发

### 10.1 Local

- Wrangler local D1/R2/Queue state，fixture seed 可重复。
- Turnstile 使用官方 test keys。
- 通知默认 sink provider；真实 provider 测试需显式环境开关和 allowlisted recipient。
- 两个本地宿主 origin 验证 CORS/popup。

### 10.2 Preview

- PR 按需部署短期 Worker/admin，使用独立或命名隔离的资源。
- 禁止复制 production PII；使用 synthetic dataset。
- 自动过期/销毁资源，销毁目标必须精确解析，不能宽泛删除。

### 10.3 Staging

- 与 production 拓扑等价，域名/密钥/数据库完全独立。
- release candidate、migration、load、restore 和 provider sandbox 在此验证。

## 11. 发布与回滚

### 11.1 发布顺序

1. CI lint/type/unit/integration/e2e/security/size/OpenAPI diff。
2. SBOM/provenance/secret/dependency/license、staging artifact checksum和 security exception expiry。
3. 备份/Time Travel readiness、最近 decrypt/restore-suppression evidence 和 migration preflight。
4. 执行 expand migration。
5. 先部署兼容新旧 event 的 jobs consumer。
6. 以同一已验证 checksum 的 Workers version渐进发布 API/assets/egress/admin。
7. smoke test public/private cache、create/read、admin MFA、Queue、provider sink、kill switch。
8. 运行 `suppressNotifications=true` 的 resumable backfill。
9. 发布带 provenance/checksum 的 SDK canary，再 stable。
10. 观察完整 SLO/安全窗口后执行 contract cleanup migration。

### 11.2 回滚

- Worker 代码可回滚到兼容当前 schema 的上一版本。
- 迁移默认不 down；通过兼容列/feature flag 停用新路径。
- Queue producer rollback 前确认 consumer 兼容旧 event。
- SDK 不能远程强制回滚，服务端至少保持声明的兼容窗口。
- 数据损坏使用 D1 Time Travel/备份恢复到新数据库，校验后切换 binding；不在原库上盲目覆盖。
- 恶意 SDK/renderer安全回滚包括 npm deprecate/公告、CDN immutable版本阻断指导和服务端兼容缓解，不能假设所有宿主立即升级。

## 12. 备份与恢复

### 12.1 备份层次

- D1 Time Travel 是快速恢复层，不替代独立导出。
- 定期通过受控 CI/运维任务导出 control 和每个 data shard，压缩/校验后写 private R2。
- 站点级 JSONL export 是可移植层，不替代全库灾难恢复。
- R2 private manifest 记录对象、size、etag/hash；公开附件本身可由 manifest 对账。
- deletion/suppression ledger、site/actor bans、notification suppression 和 audit checkpoint作为独立 recovery overlay备份，至少覆盖最长备份窗口。
- backup encryption key与业务 signing/envelope key分离；current/previous key都执行周期 decrypt test。不能解密的对象不计为有效备份。

### 12.2 恢复演练

1. 在隔离 staging 创建新 D1/R2 资源。
2. 恢复 control 和 data schema/data。
3. 在 maintenance mode恢复 deletion/suppression overlay，重放 privacy delete、unsubscribe、ban、outbound suppression；旧 `queued/sending` delivery先 reconcile，不直接发送。
4. 校验 row counts、关键聚合、随机 thread、auth 账号、outbox/delivery 状态。
5. 校验 R2 manifest、restricted/quarantine权限、audit digest和下载 hash。
6. 部署兼容 Worker，执行 tenant/cache/DSR/notification sink smoke；privacy/security owner签字后才切 binding。
7. 记录实际 RPO/RTO、suppressed/missing/conflict counts和缺口。

生产最低目标：RPO <= 24 小时、RTO <= 4 小时；达到更严格目标需要提高导出频率并验证成本。

## 13. 成本控制

主要成本驱动：

- D1 rows read/write 和存储。
- Worker requests/CPU，尤其 Markdown、FTS、SMTP 和 import。
- R2 Class A/B operations 和存储。
- Queue operations（消息大小和重试会放大）。
- Workers AI/外部 LLM tokens。
- Email/第三方 provider 额度。

控制措施：

- keyset/覆盖索引、bootstrap 合并、短缓存。
- event 只传 ID、小 payload；减少无意义 fan-out。
- AI 每站日预算、输入 cap、重复 hash cache、采样和 circuit breaker。
- 上传/存储/导出配额与生命周期。
- 通知目标/频率阈值，避免配置错误产生风暴。
- 调用前原子 usage reservation，按 deployment/provider/site/actor/operation settle；Rate Limit binding和metric不作为hard budget source of truth。
- site trust/probation和 recipient/channel/Queue fan-out hard cap；预算耗尽保留评论/inbox而停止昂贵副作用。
- 每月按站点聚合 usage，但不把高基数 site ID 放入常规 metrics label。

## 14. Runbook 列表

正式发布前必须有可执行 runbook：

- API 5xx/latency burn。
- D1 primary/replication 故障与 shard 容量告警。
- outbox/Queue backlog、DLQ 重放。
- Turnstile 全部失败或 hostname mismatch。
- moderation provider/AI budget 故障。
- Resend/SMTP/Cloudflare Email、Discord、Telegram、Bark 故障。
- R2 上传/下载/孤儿异常。
- OAuth provider/Better Auth session 故障。
- secret 泄漏与轮换。
- signing key/token family、MFA恢复/全部 owner锁死和break-glass。
- public/private cache跨 Origin/actor/site泄漏和自动 CDN绕过 Worker。
- stored XSS、恶意 SDK/npm artifact和renderer批量重渲染。
- SSRF/DNS rebinding、egress broker和自定义 endpoint紧急禁用。
- malicious tenant垃圾/钓鱼外发、provider/domain信誉和outbound kill switch。
- doxxing、可信威胁、高度受限内容、report brigading和审核员滥用。
- DSR/retention异常、audit digest mismatch和personal-data breach assessment。
- 数据误删、Time Travel、新库恢复和 binding 切换。
- SDK breaking regression 和 server compatibility mitigation。

## 15. Production readiness checklist

- [ ] 所有 binding 由 `wrangler types` 生成且与代码一致。
- [ ] compatibility date/nodejs_compat/observability/limits 已审查。
- [ ] production secret 不在源码、config、日志和前端 bundle。
- [ ] 所有 privileged account 强制 TOTP，fresh session/revoke/backup code/break-glass演练通过。
- [ ] public bootstrap/private viewer、Origin-before-cache、credential no-store、cache key/ETag/304在真实 custom domain验证。
- [ ] control/data migration 在 staging 全量数据上通过。
- [ ] D1 query plan、容量和 read replication session 已验证。
- [ ] Queue retry、DLQ、outbox drain 和重复消息已演练。
- [ ] R2 CORS/headers/lifecycle/orphan cleanup 已验证。
- [ ] quarantine/decoder/pixel/frame/EXIF、restricted/private object和Bucket Lock/audit digest已验证。
- [ ] Turnstile production hostname/action 和 test/prod key 隔离。
- [ ] Email domain SPF/DKIM/DMARC alignment、binding sender/destination allowlist、account suppression/quota隔离已检查；production preview 已关闭，lifecycle event去重/redaction/DLQ演练通过。
- [ ] SLO dashboard、告警和 runbook 有 owner。
- [ ] hard budget/fan-out/site trust/kill switch在多 POP故障负载下有效，Rate Limit binding不承担精确正确性。
- [ ] egress redirect/DNS rebinding实际验证；无法控制目标的自定义 endpoint保持disabled。
- [ ] SBOM、provenance、artifact checksum、npm短期发布身份和SDK SRI可验证。
- [ ] backup restore实际演练完成，先重放 deletion/suppression且不发送历史通知，并记录RPO/RTO。
- [ ] 渐进发布、smoke、回滚路径已演练。

## 16. Cache、安全控制与事件运维

### 16.1 Cache API operational contract

- Cache API 是每个数据中心本地缓存，不自动全局复制；命中率和stale窗口按 POP观察。
- `cache.put/match` 不实现 HTTP `stale-while-revalidate`。Blua如需 stale路径，在缓存 body metadata保存soft/hard expiry，soft过期只启动有界single-flight refresh；hard过期同步读源或返回明确降级。
- 缓存 body不含 ACAO、Set-Cookie、viewer/pending/request ID；Worker对每请求先校验当前 Origin，再读取body并生成headers。
- 网络 response默认不由自动 Cache Rule绕过 Worker。任何外层缓存变更先运行 [17-security-verification-plan.md](./17-security-verification-plan.md) SEC-CACHE全矩阵和两个真实Origin synthetic probe。
- cache purge只用于加速，不是权限撤销/数据删除的唯一正确性机制；config/content/renderer/API version与hard TTL保证收敛。

### 16.2 Security control plane

强类型 kill switch保存在control plane并短缓存，但高风险变化通过version/primary read快速生效：

| Scope | Controls |
| --- | --- |
| Deployment | public maintenance、comments pending-only、upload off、AI off、outbound all off、SDK version advisory |
| Provider/channel | circuit open、credential quarantine、new delivery off、egress host deny |
| Site | read hidden、write off、pending-only、upload off、outbound off、admin restricted |
| Job/event | consumer pause、DLQ replay off、import/export off、notification suppression |

每个开关有reason、owner、start/expiry/version和audit/security event；到期默认回到经过审批的安全状态，不静默永久遗留。季度 game day验证开关不丢outbox、不重发历史通知并能受控恢复。

### 16.3 Incident and audit integrity

- SEV-0/1 paging覆盖跨租户/cache、signing/envelope key、stored XSS/SDK供应链、恶意租户campaign、restricted content和不可恢复数据。
- Audit entry hash chain按shard维护；每日签名checkpoint写独立R2 Bucket Lock并发送不同权限sink，scheduled verifier检查gap/digest/clock异常。
- 高风险管理mutation无法写audit/security event时fail closed；普通被拒探测允许有界降级计数，writer恢复后告警/对账。
- 事件流程、breach assessment、沟通和特殊恢复见 [16-privacy-compliance-and-incident-response.md](./16-privacy-compliance-and-incident-response.md)。
