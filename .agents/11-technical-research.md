# 技术实现调研与架构决策

> 调研基线：2026-08-01。平台、库和配额会变化；涉及 API 签名、配置字段、限制和价格时，编码前重新读取官方文档与当前类型。

## 1. 选型摘要

| 领域 | 推荐 | 状态 | 理由 |
| --- | --- | --- | --- |
| Monorepo | pnpm workspace + Turborepo + Changesets | Accepted | 多应用/多 SDK 包任务图、缓存和独立发布 |
| API router | Hono | Accepted | Workers-native、Web API、middleware/OpenAPI 生态、体积小 |
| Contract | Zod + OpenAPI 3.1 | Accepted | 同一 schema 驱动校验、文档和 DTO |
| ORM | Drizzle ORM + D1 adapter | 用户约束/Accepted | 类型化 SQL、迁移可控、贴近 SQLite |
| Auth | Better Auth + Drizzle adapter | 用户约束/Accepted | TS 原生、email/password/social provider、D1/SQLite 路径 |
| Admin | SvelteKit + Cloudflare adapter | 用户约束/Accepted | SSR、server actions、Cloudflare 部署、Svelte 生态 |
| Embed | Lit custom element + headless core | Provisional | Web Component 生命周期/渲染成熟，仍保留完整定制层 |
| SSR | shared render model + static/DSD output | Provisional | 无 JS 可读、Shadow DOM 首屏；需跨框架 hydration spike |
| Markdown | unified/remark-gfm/remark-rehype/rehype-sanitize | Accepted | AST 原生清洗，不依赖浏览器 DOM，插件边界清晰 |
| KaTeX | 按需 server/client extension，`trust:false` | Provisional | 功能成熟但需控制 bundle 与 HTML schema |
| ID | UUIDv7（Web Crypto-compatible library） | Provisional | 大致有序、分布式生成、公开不可枚举 |
| Testing | Vitest + Cloudflare Workers Vitest integration + Playwright | Accepted | domain、真实 runtime binding、端到端覆盖 |
| Formatting/lint | ESLint/typescript-eslint/svelte + Prettier | Accepted | strict TS、Svelte 和 no-floating-promises 成熟支持 |
| Async | D1 outbox + Cloudflare Queues | Accepted | 解决 DB commit 与至少一次外部副作用的可靠性 |
| Objects | R2 private bucket + Asset Worker | Accepted | 对象存储、无 egress fee 特性、权限/headers 可控 |
| Search | D1 FTS5 | Accepted for 1.0 | 官方支持，足够站点级管理搜索；避免早期外部搜索系统 |
| CAPTCHA | Turnstile | 用户约束/Accepted | Cloudflare 原生、后端 Siteverify、体验轻 |
| AI moderation | Provider port；Workers AI + OpenAI-compatible adapters | Accepted architecture | 避免模型锁定，支持预算/降级/评估 |
| Email | Resend/SMTP/Cloudflare Email Service adapters | 用户约束/Accepted | 满足部署差异，业务不绑定供应商 |
| Security assurance | OWASP ASVS 5.0 L2 + selected L3 controls | Accepted | 多租户/身份/恢复需要可追踪验证，不以 WAF代替应用控制 |
| Trust & Safety | versioned policy + report/appeal + usage ledger | Accepted | 垃圾、现实伤害、恶意租户和成本攻击统一进入可审计状态机 |
| Egress | fixed provider registry；自定义 URL 经受控 broker或关闭 | Accepted pending spike | DNS预检不足以防 rebinding，任意 fetch不能分散在 adapters |

## 2. Cloudflare 调研结论

### 2.1 Workers

官方最佳实践与 Blua 的直接影响：

- 新项目保持 compatibility date 更新，并启用 `nodejs_compat` 以兼容常用依赖。
- binding 类型通过 `wrangler types` 生成，不能手写 Env。
- D1/R2/Queue 使用 binding，不从 Worker 绕 Cloudflare REST API。
- 大/未知 payload 使用 stream；不对无界 response 调用 `.text()`。
- request state 不进入 module global；所有 Promise 明确处理。
- 短背景工作用 `ctx.waitUntil()`，可靠工作仍需 Queue/outbox。
- structured logs 和 observability sampling 写入 wrangler config。

结论：Hono 只作为 HTTP adapter；业务层保持 Web API/纯 TS，避免 Node-only framework。

### 2.2 D1

已确认能力：

- SQLite 语义，支持 FTS5、JSON、math 等官方列出的扩展子集。
- 当前单库上限文档为 Paid 10 GB/Free 500 MB，Cloudflare 建议按 tenant/entity 横向扩展。
- read replication 需要 D1 Sessions API 才会使用 replica。
- replica 异步复制；session bookmark 提供 sequential consistency。
- `withSession('first-primary')` 获取最新起点，bookmark 可跨请求延续至少同样新的版本。

设计影响：

- 从第一天区分 control/data 和 `ShardRouter`。
- mutation 响应可携带 consistency token。
- 不把全局写热点放在单一计数行。
- 大站点/新站点可迁往独立 shard。

待验证：Drizzle D1 client 与 Sessions API、batch 返回/错误语义的当前最佳组合。

### 2.3 R2

官方 binding/S3 操作具有强一致性；公开自定义域经过 HTTP cache 后仍按缓存规则观察内容。设计因此使用 immutable content-addressed key，而不是覆盖同一路径。

直接浏览器上传有两种方案：

1. Asset Worker 验 opaque reservation 后把 request stream 写 R2。
2. S3-compatible presigned URL，需要 R2 access key，增加 secret/签名实现。

MVP 选 1：图片上限远低于 Worker request 上限，部署和撤销简单，也便于统一 magic byte/配额。上线前验证 streaming backpressure 和前缀检查不会意外缓冲全文件。

### 2.4 Queues

官方承诺默认 at-least-once，而不是 exactly-once。重复处理会造成外部重复通知，因此必须使用 event/delivery 业务唯一键，而不是假定 Queue message 唯一。

一个 uncaught error 可能导致 batch 级重试；每条 message 必须独立处理并明确 ack/retry。events 和 deliveries 分队列，以便不同 batching/retry/concurrency。

### 2.5 Turnstile

关键事实：

- client widget 不是安全验证，必须调用服务端 Siteverify。
- token 约 5 分钟有效且单次使用，重复/过期通常为 `timeout-or-duplicate`。
- secret 不得出现在浏览器。
- 除 `success` 外，应验证预期 hostname/action；只使用可信来源的 remote IP。
- 官方提供 test keys，production key 不用于自动化测试。

Blua 不采用独立“Turnstile validation Worker”跳转，而是在 API comment/login use case 内服务端校验，因为需要把 site policy、idempotency、origin 和业务写入作为一个流程处理。

### 2.6 TCP/SMTP

Workers `cloudflare:sockets` 支持 outbound TCP 和 STARTTLS。官方明确禁止 outbound port 25；SMTP provider 必须使用目标支持的 465/587，并验证真实连通性、TLS 和库兼容。

结论：SMTP 是 jobs Worker provider，不在 API request path；M0 必须做真实 provider spike。若目标只开放 port 25，文档明确要求选择 HTTP/Email Service。

### 2.7 Cloudflare Email Service

截至 2026-08-01 的 Cloudflare 官方资料显示：

- `send_email` binding 通过 `env.EMAIL.send()` 发送 transactional email，无需 Worker 内 API key。
- from domain 必须 onboarding；binding 可用 `allowed_sender_addresses`/`allowed_destination_addresses` 做部署层限制，类型由 `wrangler types` 获取。
- structured API 一封最多 50 recipients，但 `send()` 成功只返回 message ID，不能证明 delivered。Blua坚持一逻辑 delivery/一 recipient，并分别建模 accepted 与 provider outcome。
- 一般总消息上限当前为 5 MiB，verified destination 特例 25 MiB；Blua评论通知不启用附件，不把平台极限当 Worker 内存预算。
- Email Sending event subscriptions 可把 delivered/deferred/bounced/failed/rejected/complained 发送到 Queue，事件含 recipient/subject/SMTP detail，必须作为专门 PII ingress 去重和最小化。
- account suppression 自动吸收 hard bounce、重复 soft bounce 和 complaint，是跨租户共享状态；fallback 不能绕过，身份/恢复邮件需要不同 account/provider suppression 边界。
- zone-level GraphQL 聚合/individual datasets保留约31天，individual含 recipient和subject。新 sending domain 的 Email preview 默认开启并约保留7天完整消息，production必须关闭。
- onboarding 管理 bounce MX、SPF、DKIM、DMARC记录，但部署者仍验证 alignment/policy；HTML/text并存，处理 rate/daily quota和全部结构化错误。
- 产品自 2025 后快速演进，binding schema、配额、事件字段、附件和 account 可用性需每次发布重查。

结论：作为一等 EmailProvider，但 behind capability check；不能成为系统唯一邮件路径。正式实现采用 restricted binding、单 recipient、accepted/outcome 分离、event subscription 对账、preview default-off，并把 account suppression 当成架构隔离边界。

### 2.8 Worker Rate Limiting binding

官方文档明确该 binding 在 Cloudflare location/POP 本地计数，设计为快速、宽松和 eventually consistent；同一攻击者切 POP、并发突发时可超过表面阈值。它适合粗粒度 burst shedding，不适合：

- 全局精确配额、计费或外部 provider hard budget。
- 一次性 exchange/Turnstile/idempotency token 消费。
- “超过即绝不再调用”的 AI、邮件、R2 保证。

结论：保留 WAF/Rate Limit binding 作为第一层；昂贵操作在持久 `usage_reservations` 中先 reserve 再 settle。跨 shard provider/deployment strict cap在热点下使用按 budget key 分片的 Durable Object，而不是 D1 单热行。

### 2.9 Cache API

官方运行时文档的关键边界：

- Cache API 是 POP-local，不会因为一个 POP 的 `put()` 自动复制到其他数据中心。
- `cache.put()/match()` 不原生支持 HTTP `stale-while-revalidate`；需要应用 soft/hard expiry和有界 refresh，或只用 hard TTL。
- 含 `Set-Cookie` 的 response默认不适合作为 cache object；Blua进一步规定缓存 body不含任何 request/identity/CORS header。

结论：公共 bootstrap与viewer拆分。Worker先验证当前 Origin，再读内部 public body cache；cache key包含site/page/query/API/renderer/config/content version，响应时重新生成 ACAO。带 credential/consistency hint的读取全程 `private,no-store`。MVP不配置可绕过 Worker Origin逻辑的自动 CDN cache rule。

### 2.10 R2 Bucket Locks

Bucket Lock 可用 rule 阻止对象在指定期间/日期前被覆盖或删除，适合保护备份摘要和签名 audit checkpoint。它不是绝对不可篡改证明，也不替代独立 IAM、签名、外部摘要和 verifier。

结论：audit/backup使用独立 private bucket、分离权限和Bucket Lock；文档/UI只称 tamper-evident。定期测试lock配置、到期、签名链和恢复，而不是只检查rule存在。

## 3. Better Auth 调研结论

官方文档确认：

- email/password 通过 `emailAndPassword.enabled` 开启。
- `emailAndPassword.disableSignUp` 可关闭邮箱密码注册。
- Drizzle adapter 对 SQLite 使用 `provider: 'sqlite'`，支持提供完整 schema/字段映射。
- Hono 可把 `auth.handler(c.req.raw)` 挂载到路由。
- Cookie 默认 SameSite=Lax；跨域需要额外设置，但官方也建议尽量使用同一 site/子域。
- Safari ITP 会阻止不同域的第三方 Cookie。
- rate limit 可使用 database/custom storage，并可指定 Cloudflare 的可信 IP header。
- Security/CSRF/Origin保护不应关闭；生产应使用静态 canonical `baseURL`，不启用从不可信 proxy header推导origin的模式。
- session freshness默认语义对管理敏感操作过长，Blua目标不超过约5分钟；cookie cache会延迟撤销，敏感endpoint必须绕过/禁用。
- 2FA/TOTP plugin可覆盖credential登录；backup code默认存储行为必须按当前版本审查并显式hash/envelope，不能假设安全at-rest。
- Passkey登录与TOTP plugin组合不自动等价于统一step-up，因此1.0不开放管理员passkey直登。

设计影响：

- admin 通过同源 SvelteKit proxy/Service Binding 使用 Cookie。
- arbitrary embed 使用 popup/PKCE/token bridge，不靠 Cookie。
- `disableSignUp` 既做配置也做 endpoint contract test。
- Better Auth core schema 在 control D1，评论只保存 user projection。
- 所有拥有管理membership的账号强制TOTP；MFA reset/recovery/break-glass使用独立policy和security event。

待验证：first owner 创建 API、Cloudflare Workers 下 password hash CPU、social callback/popup 自定义完成页、session/token revoke/cookie-cache hooks、TOTP/backup code加密扩展点和passkey step-up行为。

## 4. SDK/UI 调研与取舍

### 4.1 Web Component vs iframe

Iframe 隔离强，但主题、自适应高度、SSR/SEO、宿主事件和无障碍集成成本高，不作为默认 SDK。可在未来为极端隔离场景提供独立 embed mode。

### 4.2 Lit vs vanilla DOM

Lit 提供成熟 Custom Element/模板/更新生命周期，增加少量 runtime 但能降低复杂组件的 diff 和生命周期缺陷。Artalk 的轻量基线要求通过 bundle budget 约束。

选择为 provisional：

- client embed 使用 Lit。
- headless SDK 不依赖 Lit。
- SSR 不直接假定实验 API稳定，先通过 shared render model 输出 static/DSD。
- M0 spike 若 hydration、bundle 或跨框架行为不满足退出条件，则回退到 vanilla renderer + replace-on-connect。

### 4.3 Shadow vs Light DOM

只用 Shadow DOM 无法满足“完整样式自定义”；只用 Light DOM 又容易被宿主全局 CSS 破坏。Blua 同时提供 shadow/light/headless，三者共享状态和 render model。

### 4.4 SSR

服务端输出内容解决首屏/SEO，client 使用 initial data 避免重复 bootstrap。Declarative Shadow DOM 在现代浏览器可用，但 framework hydration 与自定义元素 upgrade 需要真实矩阵验证，所以保留 static fallback。

## 5. 内容渲染

推荐 pipeline：

```text
normalize Unicode/newlines
-> remark-parse + remark-gfm
-> custom AST policy (links/images/mentions/limits)
-> remark-rehype (raw HTML disabled)
-> optional KaTeX transform
-> rehype-sanitize with explicit schema
-> stringify safe HTML + derive plain text/excerpt
```

不使用浏览器 DOMPurify 作为 Worker 的唯一清洗方式；不允许 Markdown 内原始 HTML。链接协议只允许 `http/https/mailto` 等明确列表，外链增加安全 rel。

renderer version 保存到 comment，安全规则更新后用 job 重渲染。

复杂度/隐私边界：

- byte/code point、AST node/depth、链接/mention/table/code和KaTeX宏/展开/时间分别有上限。
- `trust:false` 之外仍需要KaTeX strict、schema和CPU corpus；异常退化纯文本。
- 展示原文与 `risk_text` 分离；风险视图执行NFKC、零宽/bidi、confusable/mixed-script和URL规范化，不覆盖revision。
- 第三方头像/图片/link preview默认不由浏览器直连；通过安全代理/重编码或本地fallback，避免tracking和SSRF。

## 6. 数据与搜索取舍

### 6.1 正文 D1，附件 R2

这是性能和正确性决策，不是忽略“内容存储使用 R2”：

- D1：需要关系、事务、分页、搜索和审核的文本内容。
- R2：二进制/大对象、导入导出、归档。

如果未来合规要求把正文对象化，可增加冷归档：D1 保留当前可服务版本/摘要，R2 保留不可变 revision blob；不能在没有基准测试时把热列表改成逐条 R2 get。

### 6.2 FTS5

D1 官方支持 FTS5，适合 1.0 站点级管理搜索。限制：多租户过滤要进入 search token 并在 join 后再次验证；重建需要 resumable job。跨所有 shard 的平台搜索不在 1.0。

## 7. 通知 provider 取舍

- Resend：HTTPS、Worker 友好、成熟 transactional API，优先推荐默认外部 provider。
- SMTP：兼容既有邮箱，但 Worker TCP/TLS 和未知结果更复杂；作为可选 provider。
- Cloudflare Email Service：平台原生、无 API key binding，但需 account/domain readiness，且有 account suppression、provider-side PII analytics/preview边界；作为原生 provider。
- Discord：1.0 支持管理员频道和用户自有 incoming webhook；Discord Bot DM 需 bot/identity link，P2。
- Telegram：Bot API；用户通知需主动 deep-link 绑定。
- Bark：简单 HTTPS push；用户主动绑定 device target，自定义 endpoint 必须防 SSRF。

## 8. ADR 记录

| ADR | 决策 | 状态 |
| --- | --- | --- |
| ADR-001 | API 采用 Hono Worker，domain 与框架解耦 | Accepted |
| ADR-002 | control D1 + 可扩展 data D1 shards | Accepted |
| ADR-003 | 评论正文 D1、对象内容 R2 | Accepted |
| ADR-004 | D1 transactional outbox + Queues | Accepted |
| ADR-005 | SDK 分 headless/embed/ssr/framework adapters | Accepted |
| ADR-006 | admin 同源 Cookie；embed popup/PKCE token bridge | Accepted pending spike |
| ADR-007 | 规则/第三方/LLM 统一 moderation evidence + policy | Accepted |
| ADR-008 | 独立 api/jobs/assets/admin deploy units | Accepted |
| ADR-009 | Lit 作为默认 embed renderer | Provisional |
| ADR-010 | FTS5 作为 1.0 管理搜索 | Accepted |
| ADR-011 | 1.0 不为实时/通用热点默认引入 Durable Object；严格跨 shard budget 经 SP-16 证明需要时例外 | Superseded in part by ADR-013 |
| ADR-012 | Public bootstrap 与 private viewer/pending overlay分离；credential读取no-store | Accepted（修正原bootstrap设计） |
| ADR-013 | Rate Limit binding仅作粗限流；昂贵操作使用持久usage reservation | Accepted |
| ADR-014 | 所有privileged管理员强制TOTP，5分钟级fresh session；passkey延期 | Accepted pending auth spike |
| ADR-015 | Report/appeal/site trust/kill switch作为一等Trust & Safety领域 | Accepted |
| ADR-016 | DSR deletion ledger + restore前suppression replay；audit为tamper-evident | Accepted |
| ADR-017 | 自定义URL/remote media在egress DNS rebinding spike通过前关闭 | Accepted pending spike |
| ADR-018 | Cloudflare Email restricted binding；accepted/outcome分离；event PII专用Queue；production preview关闭；account suppression隔离 | Accepted pending SP-09 |

决策发生实质变化时追加 superseding ADR，不删除历史原因。

## 9. M0 技术 spike

| ID | 问题 | 成功条件 | 失败回退 |
| --- | --- | --- | --- |
| SP-01 | Better Auth + D1 + Hono + password no-signup | login/reset/session/revoke 可运行；sign-up 被拒；schema migration 可控 | 独立 auth Worker 或缩小 Better Auth plugin 使用 |
| SP-02 | First owner bootstrap | 使用 Better Auth 支持 hash/API 创建且只能执行一次 | 运维 CLI + 临时受保护 endpoint，仍不直写 hash |
| SP-03 | Cross-origin social popup | 两个宿主 origin 在 Safari/Chrome/Firefox 完成 PKCE/code exchange，无第三方 Cookie | 每次显式 popup + 短 access，不提供持久 session |
| SP-04 | D1 Sessions + Drizzle | bookmark 写后读、replica 路径、typed adapter 通过 | 关键 session query 使用原生 typed D1 API |
| SP-05 | Drizzle batch + outbox | comment/revision/counter/outbox/idempotency 原子，故障注入可恢复 | repository 内使用 D1 prepared batch |
| SP-06 | R2 streaming upload | 10 MiB 流式上传，内存有界，magic byte/取消/orphan 可处理 | 分块/更低上限或 S3 presigned URL |
| SP-07 | Lit DSD SSR/hydration | 4 examples 无重复 fetch/hydration warning，bundle 达标 | static fallback + client replace 或 vanilla renderer |
| SP-08 | SMTP Worker | 465/587 TLS/AUTH/send/timeout 在两个测试 provider 通过 | 标记 SMTP provider beta，推荐 Resend/CF Email |
| SP-09 | Cloudflare Email binding | account/domain/generated type、sender/destination restriction、全错误映射、单recipient、accepted/outcome event、重复/乱序、account suppression、preview关闭和PII redaction通过 | capability disabled，保留其他 provider |
| SP-10 | LLM structured moderation | Workers AI + 一个 OpenAI-compatible provider schema/timeout/cost 可测 | 先只发布 custom HTTP/规则，LLM 延后 |
| SP-11 | Artalk import | 保留 thread/time/author/status 的真实样本 dry-run/import | 先支持标准 JSONL，Artalk importer 进入 1.0 后段 |
| SP-12 | Better Auth TOTP/session hardening | 强制MFA、5分钟fresh、cookie cache撤销、backup code保护、全owner锁死恢复通过 | 缩小admin功能并使用独立step-up/session验证层；不得降为无MFA |
| SP-13 | Public/private Cache API contract | 两Origin/actor/site热cache无viewer/pending/ACAO混淆；credential no-store；soft/hard expiry实测 | 网络no-store + Worker hard TTL body cache；禁SWR/外层cache |
| SP-14 | SSRF/DNS rebinding egress | IP/IPv6/redirect/多A/AAAA/rebinding测试能约束实际目标和response | 仅固定provider host；关闭custom URL/remote media |
| SP-15 | Worker image quarantine | raster decoder/像素/frame/EXIF/transform在CPU内存预算通过，主动格式拒绝 | 更低上限/格式或隔离图像服务；不公开原图 |
| SP-16 | Usage/fan-out budget | 多POP绕过edge limit仍不能超过AI/outbound/R2 hard cap；reservation可恢复 | site预算D1 + provider/deployment按key DO；缩小fan-out |
| SP-17 | Deletion/restore/audit integrity | 从删除前备份恢复后先suppress且不重发；audit篡改被digest verifier发现 | pilot前限制数据/备份窗口，修复流程后再发布 |

每个 spike 产出：最小代码、测试、测量数据、结论、依赖版本和 ADR 更新；不是只有 demo 截图。

## 10. 风险依赖观察

- Better Auth 与 D1/Drizzle schema/API 变化。
- Cloudflare Email Service 的快速迭代和 account 可用性。
- D1 read replication/Session 与 ORM adapter 兼容。
- Lit SSR 相关包稳定性和 React custom element hydration。
- SMTP library 是否真正使用 `cloudflare:sockets` 而非 Node net/tls 假兼容。
- LLM provider 对结构化输出、数据保留和区域的差异。
- Better Auth TOTP、backup code、cookie cache和passkey插件组合的版本变化。
- Cache Rule/Cache API与Worker route次序、跨POP行为。
- Worker fetch无法pin预解析DNS时，自定义endpoint的SSRF边界。
- 图片decoder/transform在Worker CPU/内存上限内的安全性。
- 托管租户outbound信誉、abuse投诉和不同地区privacy/subprocessor要求。
- SDK 多 framework peer dependency/version matrix。

依赖使用精确 lockfile；Renovate/Dependabot 更新先过完整 compatibility suite，不自动合并 auth/runtime/ORM major。

## 11. 官方参考

### Cloudflare

- Workers best practices: <https://developers.cloudflare.com/workers/best-practices/workers-best-practices/>
- D1 limits: <https://developers.cloudflare.com/d1/platform/limits/>
- D1 read replication: <https://developers.cloudflare.com/d1/best-practices/read-replication/>
- D1 supported SQL/FTS5: <https://developers.cloudflare.com/d1/sql-api/sql-statements/>
- R2 consistency: <https://developers.cloudflare.com/r2/reference/consistency/>
- Queues delivery guarantees: <https://developers.cloudflare.com/queues/reference/delivery-guarantees/>
- Turnstile Siteverify: <https://developers.cloudflare.com/turnstile/get-started/server-side-validation/>
- TCP sockets/SMTP port 25: <https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/>
- Email Service: <https://developers.cloudflare.com/email-service/>
- Email Service Workers API: <https://developers.cloudflare.com/email-service/api/send-emails/workers-api/>
- Email Service send binding restrictions: <https://developers.cloudflare.com/email-service/configuration/send-bindings/>
- Email Service limits: <https://developers.cloudflare.com/email-service/platform/limits/>
- Email Service event subscriptions: <https://developers.cloudflare.com/email-service/platform/event-subscriptions/>
- Email Service metrics and analytics: <https://developers.cloudflare.com/email-service/observability/metrics-analytics/>
- Email Service logs and preview: <https://developers.cloudflare.com/email-service/observability/logs/>
- Email Service suppressions: <https://developers.cloudflare.com/email-service/concepts/suppressions/>
- Email Service domain configuration: <https://developers.cloudflare.com/email-service/configuration/domains/>
- Worker Rate Limiting binding: <https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/>
- Cache API: <https://developers.cloudflare.com/workers/runtime-apis/cache/>
- R2 Bucket Locks: <https://developers.cloudflare.com/r2/buckets/bucket-locks/>

### Application stack

- Better Auth email/password: <https://www.better-auth.com/docs/authentication/email-password>
- Better Auth Drizzle adapter: <https://www.better-auth.com/docs/adapters/drizzle>
- Better Auth Hono: <https://www.better-auth.com/docs/integrations/hono>
- Better Auth cookies: <https://www.better-auth.com/docs/concepts/cookies>
- Better Auth security: <https://www.better-auth.com/docs/reference/security>
- Better Auth session management: <https://www.better-auth.com/docs/concepts/session-management>
- Better Auth rate limiting: <https://www.better-auth.com/docs/concepts/rate-limit>
- Better Auth two-factor: <https://www.better-auth.com/docs/plugins/2fa>
- Better Auth passkey: <https://www.better-auth.com/docs/plugins/passkey>
- Drizzle Cloudflare D1: <https://orm.drizzle.team/docs/connect-cloudflare-d1>
- Hono Cloudflare Workers: <https://hono.dev/docs/getting-started/cloudflare-workers>
- SvelteKit Cloudflare adapter: <https://svelte.dev/docs/kit/adapter-cloudflare>
- Resend Cloudflare Workers: <https://resend.com/docs/send-with-cloudflare-workers>

### Product baseline

- Artalk intro/features: <https://artalk.js.org/zh/guide/intro.html>
- Artalk frontend config: <https://artalk.js.org/zh/guide/frontend/config.html>
- Artalk moderation: <https://artalk.js.org/zh/guide/backend/moderator.html>
- Artalk notifications: <https://artalk.js.org/zh/guide/backend/admin_notify.html>
- Artalk migration: <https://artalk.js.org/zh/guide/transfer.html>

### Security、identity 与 privacy baseline

- OWASP ASVS 5.0.0: <https://owasp.org/www-project-application-security-verification-standard/>
- OWASP API Security Top 10 2023: <https://owasp.org/API-Security/>
- OAuth 2.0 Security Best Current Practice, RFC 9700: <https://www.rfc-editor.org/rfc/rfc9700>
- NIST SP 800-63B-4: <https://pages.nist.gov/800-63-4/sp800-63b.html>
- OWASP Cheat Sheet Series: <https://cheatsheetseries.owasp.org/>

上述基线用于工程控制和测试映射，不构成法规合规认证。GDPR、Singapore PDPA、CCPA/CPRA、PIPL、儿童/特殊类别等适用性由deployment privacy profile和法律评审确定，见 [16-privacy-compliance-and-incident-response.md](./16-privacy-compliance-and-incident-response.md)。
