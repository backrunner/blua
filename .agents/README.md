# Blua 实现文档集

> 状态：Draft v0.3  
> 基线日期：2026-08-01  
> 适用范围：Blua 评论服务、嵌入式 SDK、框架组件、Svelte 管理端及 Cloudflare 基础设施

## 1. 文档目的

本目录是 Blua 的产品与工程实现基线。它回答以下问题：

- Blua 要解决什么问题，1.0 必须具备哪些能力。
- 如何在 Cloudflare Workers、D1、R2、Queues 和 Turnstile 上实现这些能力。
- 多站点、评论线程、身份、审核、通知和 SDK 之间如何划分边界。
- 项目如何分阶段交付，每个阶段如何验收。
- 哪些结论已确定，哪些结论必须通过技术预研验证。

本目录不是市场宣传材料，也不是最终用户文档。实现发生变化时，代码、OpenAPI、数据库迁移和这里的对应文档必须在同一个变更中更新。

## 2. 文档导航

| 文档 | 内容 | 主要读者 |
| --- | --- | --- |
| [01-product-requirements.md](./01-product-requirements.md) | 产品目标、角色、功能与非功能需求、验收标准 | 产品、研发、测试 |
| [02-artalk-parity.md](./02-artalk-parity.md) | Artalk 功能对标、阶段归属和有意差异 | 产品、研发 |
| [03-system-architecture.md](./03-system-architecture.md) | 总体架构、运行时拓扑、请求与事件流程 | 架构、后端、运维 |
| [04-module-design.md](./04-module-design.md) | Monorepo、模块边界、依赖方向、核心端口 | 全体研发 |
| [05-domain-and-data.md](./05-domain-and-data.md) | 领域模型、D1 表、索引、R2 布局、数据生命周期 | 后端、数据、测试 |
| [06-api-and-events.md](./06-api-and-events.md) | HTTP API、鉴权、错误、游标、幂等和领域事件 | 后端、SDK、集成方 |
| [07-sdk-and-admin.md](./07-sdk-and-admin.md) | Headless SDK、Web Component、SSR、框架适配与管理端 | 前端、SDK |
| [08-auth-security-moderation.md](./08-auth-security-moderation.md) | Better Auth、跨站登录、安全模型、Turnstile 与反垃圾 | 安全、后端、SDK |
| [09-notifications.md](./09-notifications.md) | 邮件、Discord、Telegram、Bark、队列和投递幂等 | 后端、运维 |
| [10-cloudflare-operations.md](./10-cloudflare-operations.md) | Cloudflare 资源、环境、性能、可观测性、备份与发布 | 平台、运维、后端 |
| [11-technical-research.md](./11-technical-research.md) | 技术选型、官方约束、替代方案和验证项 | 架构、技术负责人 |
| [12-project-plan.md](./12-project-plan.md) | 工作流、团队协作、质量门禁和风险管理 | 项目负责人、研发 |
| [13-roadmap-and-milestones.md](./13-roadmap-and-milestones.md) | 路线图、里程碑、依赖与逐阶段退出条件 | 全体成员 |
| [14-security-threat-model.md](./14-security-threat-model.md) | 资产、边界、攻击者、abuse paths、TM-001 至 TM-016 和 review focus | 安全、架构、运维 |
| [15-abuse-and-trust-safety.md](./15-abuse-and-trust-safety.md) | 反规避、预算、举报/申诉、恶意租户和审核员滥用 | Trust & Safety、产品、后端 |
| [16-privacy-compliance-and-incident-response.md](./16-privacy-compliance-and-incident-response.md) | 数据清单、DSR、保留、恢复抑制、审计与事件响应 | 隐私、安全、运维 |
| [17-security-verification-plan.md](./17-security-verification-plan.md) | 安全测试矩阵、Cloudflare 配置证据、供应链与发布门禁 | 安全、QA、全体研发 |
| [18-implementation-status.md](./18-implementation-status.md) | 当前实现证据、已知缺口、兼容例外和下一增量 | 全体成员 |

## 3. 已冻结的关键决策

1. 全仓库使用 TypeScript，开启严格类型检查；运行时核心不接受 `any` 逃逸。
2. API 运行在 Cloudflare Workers，采用 Hono；契约以 OpenAPI 3.1 和运行时 schema 为准。
3. 关系型热数据使用 Drizzle ORM + D1；二进制对象、附件、导入导出包和归档使用 R2。
4. 评论 Markdown 正文与经过清洗的 HTML 保存在 D1。逐条正文放入 R2 会造成评论列表 N+1 读取和跨存储一致性问题，因此不作为默认实现。
5. 评论写入与领域事件使用 D1 transactional outbox；Queues 只承诺至少一次投递，所有消费者必须幂等。
6. 管理端使用 SvelteKit，并通过同源代理或 Service Binding 调用 API，避免管理会话依赖跨站 Cookie。
7. SDK 分为 headless client、参考 Web Component、SSR helper 和 React/Vue/Svelte 薄适配层。
8. Better Auth 负责会话和账号。密码登录只允许预创建账号，`disableSignUp` 必须开启；评论者可使用访客身份或配置的社交登录。
9. 嵌入任意域名时不依赖第三方 Cookie。社交登录使用弹窗、PKCE、一次性交换码和站点/来源受限的短期令牌。
10. Turnstile 是风险门控，不是完整反垃圾系统。规则、第三方审核和大模型审核统一通过 moderation pipeline 编排。
11. 通知和耗时审核不阻塞评论请求；邮件、Discord、Telegram、Bark 均实现为可替换 provider。
12. MVP 先使用一个 data shard，但控制面和数据面从第一天隔离，使后续增加 D1 shard 不改公开 API。
13. 公共 bootstrap 只返回公开配置、页面和 published threads；viewer、作者 pending 和 capability 使用独立私有 overlay。任何携带 Cookie、Authorization、guest token 或 consistency token 的读取均 `private, no-store`。
14. 托管模式把恶意租户纳入攻击模型：站点需要 domain verification、probation、分层预算、outbound suspension 和部署级 kill switch。
15. 所有 privileged 管理账号强制 TOTP MFA；敏感操作要求不超过约 5 分钟的 fresh session，恢复码不得以可直接使用的明文保存。
16. 安全目标按 OWASP ASVS 5.0 Level 2，身份、租户隔离、密钥、审计和恢复控制向 Level 3 靠拢；实现必须以测试/配置 evidence 证明。
17. 删除由跨 D1、R2、FTS、cache、通知、导出和第三方的 workflow 完成；恢复备份后必须先重放 deletion/suppression ledger 再开放流量。

这些决策的理由和边界见 [03-system-architecture.md](./03-system-architecture.md) 与 [11-technical-research.md](./11-technical-research.md)。

## 4. 默认产品假设

- Blua 是一个可自托管、也可作为多租户服务运行的系统；一个部署可管理多个站点。
- 站点公开评论默认允许访客模式，站点管理员可改为登录后评论或关闭评论。
- 社交登录 provider 由部署者配置；1.0 至少验证 GitHub 和 Google，其他 Better Auth provider 按兼容矩阵开放。
- 管理员账号通过 bootstrap/invite 创建，不提供公开密码注册页或注册 API。
- 内容默认公开可读；私有站点和付费计费系统不属于 1.0。
- 默认数据区域由部署者的 Cloudflare 资源位置决定；跨区域合规是部署配置，不在应用层伪造保证。
- 官方托管与自托管均在设计范围；若最终不运营官方托管，可关闭租户准入/信誉控制，但不能删除租户隔离、资源上限和外部攻击防护。
- 目前假设不专门面向未成年人或医疗/金融等高敏感社区；若产品范围变化，必须先完成 DPIA/法律与 Trust & Safety 专项评审。
- 路线图按 4 名工程师加兼职设计/测试估算。单人实现需要约 2.5 到 3 倍时间。

## 5. 需求优先级

- **P0**：MVP 或生产安全所必需；缺失时不可发布。
- **P1**：1.0 对标能力；可在 MVP 后完成，但必须进入 1.0。
- **P2**：增强能力；不阻塞 1.0。
- **Deferred**：明确不进入当前路线图。

## 6. 事实来源与有效期

平台限制和第三方 API 会变化。本文件集在 2026-08-01 依据官方资料复核。任何涉及配额、价格、配置字段或 API 类型的实现，都必须在编码时重新核对官方文档和当前依赖类型，而不能复制本目录中的数字作为永久事实。

当前仓库已进入 M0 Foundation 实现，已有可运行的 Worker、SvelteKit Admin、D1 schema/migration、测试和 CI 基线；逐项证据与未完成范围见 [18-implementation-status.md](./18-implementation-status.md)。这不代表 M0 已退出，更不代表 production ready。文档中未在实现状态或 [17-security-verification-plan.md](./17-security-verification-plan.md) 中关联到实际测试/配置证据的控制，仍不得在发布说明、审计或客户材料中表述为“已实现/已验证”。

参考入口集中在 [11-technical-research.md](./11-technical-research.md)。

## 7. 文档变更规则

- 产品范围变化：更新需求 ID、对标矩阵和里程碑。
- API 变化：先更新 schema/OpenAPI，再更新 API 文档和 SDK contract test。
- 数据变化：提交可回滚迁移、数据生命周期影响和备份恢复说明。
- 安全变化：补充威胁、控制措施、日志字段和测试用例。
- 隐私/防滥用变化：更新 processing inventory、retention/DSR、provider data flow、预算/fan-out、举报/申诉和事件 runbook。
- 架构决策变化：在技术调研文档增加 ADR，保留旧决策及替换原因。
