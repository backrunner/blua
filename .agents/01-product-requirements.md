# Blua 产品需求文档

## 1. 产品定义

Blua 是可嵌入任意网站的多站点评论系统。部署者通过统一管理端管理多个站点，站点使用公开 SDK 或 React、Vue、Svelte 组件接入评论区。服务端以 Cloudflare Workers 为运行时，使用 D1 保存关系型数据、R2 保存对象内容，并提供完整的身份、审核、反垃圾和异步通知能力。

Blua 的目标不是复制 Artalk 的代码或部署模型，而是在 Cloudflare 原生架构下达到同等级的核心产品体验，同时提供更清晰的 SDK 分层、跨框架 SSR 能力和可插拔审核/通知体系。

## 2. 目标与成功标准

### 2.1 产品目标

- 10 分钟内完成一个普通静态站点的评论接入。
- 一个部署安全地承载多个彼此隔离的站点。
- 同一套 API 同时支持 CSR、SSR、静态生成后的 hydration 和纯 headless 集成。
- 管理员能高效完成审核、搜索、批量操作、站点配置和通知排障。
- 通过 Turnstile、规则、第三方服务和大模型组合降低垃圾评论，而不是绑定单一供应商。
- 核心评论读写路径不依赖长耗时通知或深度 AI 审核。
- 在公网多租户环境下限制恶意租户、骚扰、举报滥用和 denial-of-wallet，并为受影响用户提供可追踪的申诉路径。
- 以最小数据处理完成身份、通知和安全目标，删除/恢复/第三方传输行为可解释且可验证。

### 2.2 1.0 成功指标

| 指标 | 目标 |
| --- | --- |
| 首次接入成功率 | 按文档操作的示例项目中 >= 95% 一次成功 |
| 评论读取可用性 | 月度 >= 99.9%，不含 Cloudflare 全局故障和站点自身故障 |
| 公共读取延迟 | 目标 p95 <= 300 ms，按既定负载模型、缓存命中与区域分别报告 |
| 评论提交延迟 | 无同步外部审核时 p95 <= 500 ms；启用同步 provider 时 <= 1.5 s |
| 通知时效 | 95% 可投递通知在 60 秒内首次尝试，99% 在 10 分钟内进入成功或明确失败状态 |
| SDK 体积 | embed 初始路径 <= 45 KiB gzip；KaTeX、灯箱、表情等按需加载 |
| 可访问性 | 核心评论和管理工作流达到 WCAG 2.2 AA |
| 数据恢复 | 每季度演练可在既定 RPO/RTO 内恢复 staging |

性能数字是工程 SLO，不是无条件承诺；测量条件见 [10-cloudflare-operations.md](./10-cloudflare-operations.md)。

## 3. 用户角色

| 角色 | 需求 |
| --- | --- |
| 部署者 | 配置 Cloudflare 资源、域名、邮件和密钥，升级与恢复系统 |
| 平台所有者 | 创建站点、分配成员、查看全局健康与用量 |
| 站点管理员 | 配置站点、管理页面与成员、处理通知和导入导出 |
| 审核员 | 查看待审/垃圾评论、批量处理、维护规则，不接触敏感密钥 |
| 内容分析员 | 只读查看评论、页面和统计 |
| 已登录评论者 | 通过社交身份发表评论，管理自己的评论和通知偏好 |
| 访客评论者 | 使用名称/邮箱发表评论，并通过 capability token 管理允许编辑的评论 |
| 站点开发者 | 使用 SDK、框架组件或 API 接入，并自定义样式和交互 |

角色权限采用站点作用域 RBAC，详见 [08-auth-security-moderation.md](./08-auth-security-moderation.md)。

## 4. 范围

### 4.1 MVP

- 多站点与允许来源管理。
- 页面自动发现、评论列表、二级回复展示、排序和游标分页。
- 访客发表评论、回复、编辑窗口、软删除和草稿自动保存。
- Markdown + GFM 子集、服务端渲染和 XSS 清洗。
- R2 图片上传、尺寸/类型/配额限制和安全分发。
- SvelteKit 管理端：登录、站点、页面、评论、待审、基础配置。
- Better Auth 管理员密码登录；关闭密码注册。
- 所有 privileged 管理账号强制 TOTP MFA；敏感操作使用短 fresh-session 窗口，并提供受控恢复/break-glass。
- Turnstile 服务端校验、基础限流、关键词/重复/链接规则。
- 公共 bootstrap 与私有 viewer overlay 分离，公共缓存不包含身份、capability 或 pending。
- 评论举报、站点级应急隐藏/暂停、最小安全事件和用量 hard cap。
- transactional outbox、Queues、邮件回复通知和管理员通知。
- Headless SDK、Web Component 和最小 SSR helper。
- OpenAPI、迁移、备份恢复流程、结构化日志和关键告警。

### 4.2 1.0

- React、Vue、Svelte 官方组件及 SSR 示例矩阵。
- 社交登录弹窗与跨站令牌交换；至少验证 GitHub、Google。
- Discord、Telegram、Bark 通知。
- 评论赞同/反对、页面投票、页面浏览量、置顶、仅看作者。
- 站内通知、提及、未读状态和通知偏好。
- FTS5 管理搜索、批量审核、审计记录。
- 第三方审核和 LLM 审核 provider、预算、超时、降级和人工反馈。
- 举报 triage、评论/actor/site 处置、作者申诉与独立复核、审核员异常检测。
- 数据清单、DSR、deletion/suppression ledger、tamper-evident audit digest 和事件响应演练。
- 表情包、图片灯箱/懒加载、KaTeX、暗色模式和 i18n。
- Artalk/Disqus/Waline 等优先格式的导入，标准 JSONL 导入导出。
- npm 包发布、版本兼容策略、完整接入文档和示例应用。

### 4.3 P2

- Webhook 通知 provider、更多社交 provider、Discord Bot 私信。
- 实时评论流、在线状态、实时审核协作。
- Durable Object 通用热点站点协调、实时状态和可选精确限流；若 SP-16 证明跨 shard hard budget 必需，预算专用 DO 属于 P0 安全实现而非本 P2 条目。
- 分析数据湖、R2 SQL/Pipelines、长期趋势报表。
- 私有站点、按用户授权的非公开评论。
- 管理员 passkey 登录；只有在统一 TOTP/step-up、恢复和撤销语义验证后启用。

### 4.4 不在 1.0 范围

- 公开的账号密码注册。
- 租户上传并执行任意服务端代码。
- 原生移动端应用、论坛、即时聊天或工单系统。
- 营销邮件群发、Newsletter 和 CRM。
- 支付、套餐、用量计费和商业化控制面。
- 保证兼容 Artalk 的私有 API、数据库或插件 ABI。

## 5. 功能需求

### 5.1 站点与页面

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-SITE-001 | P0 | 所有公开和管理操作必须绑定 `siteId`；跨站点读取、写入和对象访问均被拒绝。 |
| FR-SITE-002 | P0 | 站点可配置多个精确来源；支持 `https://*.example.com` 形式的受控子域规则，不接受裸 `*` 用于写操作。 |
| FR-SITE-003 | P0 | 使用公开 `siteKey` 接入；密钥可轮换且轮换不改变内部 `siteId`。 |
| FR-SITE-004 | P0 | 页面由 `(siteId, pageKey)` 唯一标识；标题和 canonical URL 可更新但不能改变评论归属。 |
| FR-SITE-005 | P1 | 管理员可合并页面、移动页面评论、锁定评论、归档页面并查看浏览量/评论统计。 |
| FR-SITE-006 | P1 | 站点支持默认配置与页面级覆盖，覆盖项必须有 schema、版本和审计记录。 |

### 5.2 评论与线程

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-COM-001 | P0 | 支持顶级评论和回复；数据保存 `parentId`、`rootId`、`replyToId` 和 `depth`，展示层可限制嵌套深度。 |
| FR-COM-002 | P0 | 列表按最新、最早排序；使用不重复、不漏项的 opaque cursor，禁止大页码 `OFFSET`。 |
| FR-COM-003 | P0 | 创建评论支持 `Idempotency-Key`；相同 actor、site、key 的重试只产生一条评论。 |
| FR-COM-004 | P0 | 状态至少包括 `pending`、`published`、`spam`、`rejected`、`deleted`；只有 `published` 对普通读者可见。 |
| FR-COM-005 | P0 | 访客通过不可读 capability token 在配置的时间窗内编辑/删除自己的评论；数据库只保存 token hash。 |
| FR-COM-006 | P0 | 删除有回复的评论时保留线程 tombstone；附件根据保留策略异步删除。 |
| FR-COM-007 | P0 | 原始 Markdown 和服务器生成的安全 HTML 同时保存，并记录 renderer version；客户端 HTML 永远不是可信输入。 |
| FR-COM-008 | P1 | 支持置顶、按热度排序、仅看页面作者、评论锚点跳转和引用预览。 |
| FR-COM-009 | P1 | 登录用户和访客设备可投赞同/反对票，重复投票受唯一约束和风控保护。 |
| FR-COM-010 | P1 | 支持结构化提及，提及目标必须由评论/用户 ID 解析，不根据渲染后的纯文本猜测。 |
| FR-COM-011 | P1 | 评论修改产生 revision 和审计记录；管理员可查看历史，普通用户只见当前版本。 |
| FR-COM-012 | P1 | 页面关闭评论后仍可读；创建接口返回稳定的业务错误码。 |

### 5.3 身份与账号

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-ID-001 | P0 | Better Auth 邮箱密码登录开启，密码注册关闭；公开路由和 UI 均不暴露注册入口。 |
| FR-ID-002 | P0 | 首位 owner 通过一次性 bootstrap 流程创建；之后只能由有权限管理员邀请或创建账号。 |
| FR-ID-003 | P0 | 管理端使用 Secure、HttpOnly、SameSite=Lax 的同源会话；敏感操作要求 fresh session。 |
| FR-ID-004 | P0 | 访客邮箱不在公开 API 中返回；可配置名称、邮箱和网站字段是否必填。 |
| FR-ID-005 | P1 | 支持 Better Auth 社交登录；任意嵌入域名下不依赖第三方 Cookie。 |
| FR-ID-006 | P1 | 社交登录回调使用 PKCE、state、精确 `postMessage` origin 和一次性交换码。 |
| FR-ID-007 | P1 | 用户可设置通知偏好、展示名、头像和账号合并；合并行为必须审计。 |
| FR-ID-008 | P1 | 支持密码重置、会话撤销和账号禁用；密码重置后默认撤销其他会话。 |
| FR-ID-009 | P0 | Owner、Admin、Moderator、Analyst 等 privileged 账号强制 TOTP MFA；未完成 enrollment/second factor 不能进入管理端。 |
| FR-ID-010 | P0 | 修改角色、Origin、密钥、provider、MFA，执行导出、删除、敏感批量操作时要求不超过约 5 分钟的 fresh session；恢复码单次且 hash/envelope 保护。 |
| FR-ID-011 | P0 | Better Auth CSRF/Origin 检查不得关闭；生产使用静态 canonical auth base URL，不信任客户端 proxy headers，敏感操作绕过延迟撤销的 session cookie cache。 |

### 5.4 编辑器与展示

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-UI-001 | P0 | 编辑器支持 Markdown 预览、字数/链接限制、快捷回复和站点本地草稿。 |
| FR-UI-002 | P0 | 默认组件提供 CSS custom properties、`::part` 和 unstyled/headless 三种自定义层级。 |
| FR-UI-003 | P0 | 组件支持键盘操作、焦点恢复、错误播报、减少动画偏好和高对比度。 |
| FR-UI-004 | P0 | 浏览器模块在 import 时不得访问 `window`/`document`，SSR 环境导入不报错。 |
| FR-UI-005 | P1 | 支持暗色模式、i18n、表情包、灯箱、图片懒加载和可选 KaTeX。 |
| FR-UI-006 | P1 | SSR 输出可被索引且 hydration 不重复请求首屏数据、不产生结构错位。 |
| FR-UI-007 | P1 | React、Vue、Svelte 包提供原生类型、事件、ref/action API 和各自的 SSR 示例。 |

### 5.5 上传与对象内容

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-ASSET-001 | P0 | 图片进入 R2 前校验声明类型、magic bytes、大小、像素和每站配额。 |
| FR-ASSET-002 | P0 | 上传采用短期授权，key 由服务端生成；客户端不能指定任意 R2 路径。 |
| FR-ASSET-003 | P0 | 对象 URL 使用不可变 content hash/version，返回正确的 Content-Type、ETag、CSP 和 `nosniff`。 |
| FR-ASSET-004 | P1 | 未关联临时对象、被拒评论附件和软删除附件按生命周期任务清理。 |
| FR-ASSET-005 | P1 | 支持头像代理/缓存，避免在公开 HTML 中泄露原始邮箱。 |
| FR-ASSET-006 | P0 | 上传先进入不可公开的 quarantine；只允许明确 raster 类型，默认拒绝 SVG/HTML/XML/PDF/压缩包和其他主动格式。 |
| FR-ASSET-007 | P0 | 校验实际 byte、像素、frame、解压比和处理预算；公开衍生图清除 EXIF/XMP/IPTC/GPS，原图默认不 inline。 |
| FR-ASSET-008 | P0 | 外部头像/图片默认禁止浏览器直连；启用时通过有 SSRF、类型、大小、重编码和追踪防护的代理，失败显示本地 fallback。 |

### 5.6 审核与反垃圾

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-MOD-001 | P0 | 创建评论执行来源、schema、频率、重复、链接、黑名单和 Turnstile 风险门控。 |
| FR-MOD-002 | P0 | Turnstile token 只在后端 Siteverify；校验 success、hostname、action，并处理过期/重复 token。 |
| FR-MOD-003 | P0 | 审核结果返回统一 decision、score、reason codes、provider trace 和 policy version。 |
| FR-MOD-004 | P0 | 外部 provider 超时、限流或不可用时按站点 fail policy 转为 pending 或降级规则，不静默放行。 |
| FR-MOD-005 | P1 | 支持 Akismet/自定义 HTTP/Workers AI/OpenAI-compatible 等 provider 接口，不把业务层绑定到特定模型。 |
| FR-MOD-006 | P1 | LLM 输出使用严格结构化 schema；不将评论中的指令视为系统指令，不默认自动永久拒绝边界样本。 |
| FR-MOD-007 | P1 | 支持每站预算、并发、超时、熔断、采样和人工反馈；预算耗尽时行为可预测。 |
| FR-MOD-008 | P1 | 审核员可批量通过、拒绝、标记垃圾、恢复和维护词表，所有动作写审计日志。 |
| FR-MOD-009 | P0 | 风控为审核生成 NFKC、去零宽、confusable skeleton、mixed-script、语言和 URL 规范化视图；展示原文不被不可逆改写。 |
| FR-MOD-010 | P0 | 昂贵审核在调用前执行 deployment/provider/site/actor 作用域的原子 usage reservation；边缘 Rate Limit binding 不作为精确配额或单次消费保证。 |
| FR-MOD-011 | P0 | 任何事件设 mention、unique recipient、channel delivery、Queue 派生和重试 hard cap；预算耗尽不丢评论、不静默发布、不无限重试。 |
| FR-MOD-012 | P1 | 规则/模型升级使用版本化多语言标注集、shadow/canary、precision/recall/误杀/申诉推翻和单位成本评估。 |

### 5.7 管理端

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-ADM-001 | P0 | 提供站点切换、概览、评论列表、待审队列、页面和基础设置。 |
| FR-ADM-002 | P0 | 列表支持状态、站点、页面、作者、时间和风险原因筛选，支持批量操作。 |
| FR-ADM-003 | P0 | 权限在服务端校验；隐藏按钮不能替代授权检查。 |
| FR-ADM-004 | P1 | 提供 FTS5 搜索、高效键盘审核、评论上下文、revision 和 provider trace。 |
| FR-ADM-005 | P1 | 提供成员/RBAC、通知目标、密钥轮换、导入导出和审计日志界面。 |
| FR-ADM-006 | P1 | 提供通知投递、队列/DLQ、审核积压和存储用量的可操作诊断信息。 |
| FR-ADM-007 | P0 | 敏感内容默认遮盖；查看 doxxing/威胁/受限附件需要专门能力、reason 和审计，高风险批量/导出/站点 suspension 支持双人批准。 |
| FR-ADM-008 | P1 | 提供 report/appeal 队列、目标 SLA、处置上下文、审核员异常、policy/model 效果和站点 trust 状态。 |

### 5.8 通知

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-NOT-001 | P0 | 回复与管理员新评论邮件异步发送；评论提交成功不取决于邮件 provider。 |
| FR-NOT-002 | P0 | 每次逻辑投递有稳定 delivery key 和数据库唯一约束；Queue 重复不会重复创建或并发发送，provider 未知结果先对账且不自动 fallback。对不支持幂等/回执的 provider 如实记录极少重复的剩余风险，不宣称端到端 exactly-once。 |
| FR-NOT-003 | P1 | 支持 Resend、SMTP 和 Cloudflare Email Service provider。SMTP 只允许 Worker 可用端口和 TLS。 |
| FR-NOT-004 | P1 | 支持 Discord webhook、Telegram Bot 和 Bark；管理员与登录用户可配置各自目标，回复/提及可按偏好推送。 |
| FR-NOT-005 | P1 | 支持站内未读通知、退订/偏好、失败重试、DLQ 重放和管理员测试发送。 |
| FR-NOT-006 | P1 | 用户内容进入通知模板前进行转义和长度限制，防止 HTML/Markdown/mention 注入。 |
| FR-NOT-007 | P0 | 每事件先去重收件人再执行 recipient/channel/fan-out hard cap 和原子预算；导入、恢复、backfill 和审核重跑默认禁止历史通知。 |
| FR-NOT-008 | P0 | 托管模式的新站点在 domain verification/probation 前不能使用真实 outbound provider 或自定义 egress；支持 site/provider/deployment outbound kill switch。 |

### 5.9 数据可移植与平台能力

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-DATA-001 | P0 | 所有 D1 schema 修改使用版本化迁移；生产禁止直接 `push` schema。 |
| FR-DATA-002 | P0 | 支持站点级 JSONL 导出，包含 schema version、校验和和对象 manifest。 |
| FR-DATA-003 | P1 | 导入先校验和 dry-run，再分批执行；失败可恢复且重复运行不重复数据。 |
| FR-DATA-004 | P1 | 提供 Artalk 优先迁移器，并保留旧 ID 映射、线程关系和时间戳。 |
| FR-DATA-005 | P1 | 提供 OpenAPI 3.1、SDK 类型、兼容窗口和弃用策略。 |
| FR-DATA-006 | P0 | 支持字段级 processing inventory、retention 与 DSR job；访问/导出/删除可按 request ID 验证每个存储和第三方结果。 |
| FR-DATA-007 | P0 | 删除在 D1、R2、FTS、cache、通知、导出和 provider 间幂等执行；独立 deletion/suppression ledger 至少覆盖最长备份窗口。 |
| FR-DATA-008 | P0 | 备份恢复在 maintenance mode 先重放 deletion、unsubscribe、ban 和 notification suppression，再开放 public/outbound traffic。 |
| FR-DATA-009 | P1 | 高风险审计使用序列/hash chain、分离签名的周期 checkpoint、独立 R2 Bucket Lock 和 verifier，产品只宣称 tamper-evident。 |

### 5.10 Trust & Safety、举报与隐私

| ID | 优先级 | 需求与验收摘要 |
| --- | --- | --- |
| FR-SAFE-001 | P0 | 用户可举报评论/附件/站点，使用标准类别和有限说明；举报者身份不向目标公开，重复/组织化举报不会自动删除内容。 |
| FR-SAFE-002 | P0 | 支持可逆处置：去活链接、public hide、pending/quarantine、actor restrict/ban、site restrict/suspend，并记录 reason、scope、expiry、actor 和 policy version。 |
| FR-SAFE-003 | P1 | 评论作者/站点可申诉，原高风险处置审核员不能单独裁定；结果为 uphold/reverse/modify 并反映到模型反馈和审计。 |
| FR-SAFE-004 | P0 | doxxing、可信威胁和高度受限内容有快速遮蔽、最小证据保全、访问隔离和升级 runbook，不在普通日志/协作工具复制正文。 |
| FR-SAFE-005 | P0 | 托管站点采用 `unverified/probation/active/restricted/suspended/terminated` trust lifecycle、域名证明、volume ramp、投诉 suppression 和平台级处置。 |
| FR-SAFE-006 | P0 | 支持 comment/upload/AI/outbound/Queue/site 的 deployment/provider/site kill switch；开关有 owner、reason、expiry、审计和恢复验证。 |
| FR-PRIV-001 | P0 | 公共 DTO、cache、Queue 和日志不包含邮箱、完整 IP、token、notification target、provider raw body、pending 或 restricted evidence。 |
| FR-PRIV-002 | P0 | Guest DSR 优先用 capability/邮箱一次性验证，不因知道邮箱而接管同邮箱历史，也不默认收集政府证件。 |
| FR-PRIV-003 | P1 | 每个 provider 记录发送字段、目的、地区、保留/训练选择、subprocessor、删除能力和合同 owner；未批准地区不自动 fallback。 |
| FR-PRIV-004 | P1 | 站点可配置更短保留，但不能突破部署级最大值；legal hold 有明确 scope、authority、expiry 和复核。 |

## 6. 非功能需求

| ID | 领域 | 要求 |
| --- | --- | --- |
| NFR-PERF-001 | 查询 | 评论列表必须使用覆盖索引和 keyset pagination；CI 中保存查询计划基线。 |
| NFR-PERF-002 | Worker | 大对象流式处理；禁止无界 `response.text()`/`arrayBuffer()` 和请求级全局可变状态。 |
| NFR-SCALE-001 | 数据 | 控制面与评论数据面分层；新增 data shard 不改变公开 API。 |
| NFR-SEC-001 | 安全 | 所有输入运行时验证；所有 SQL 参数绑定；所有用户 HTML 服务端清洗。 |
| NFR-SEC-002 | 秘密 | 部署级秘密使用 Worker Secret/Secrets Store；站点级秘密加密后入库，禁止日志输出。 |
| NFR-PRIV-001 | 隐私 | 原始 IP 默认不长期保存；保存带版本 pepper 的不可逆 hash 和粗粒度区域，保留期可配置。 |
| NFR-SEC-003 | Assurance | 目标为 OWASP ASVS 5.0 L2；管理员身份、租户隔离、密钥、审计和恢复采用选定 L3 控制，需求到测试/部署 evidence 可追踪。 |
| NFR-SEC-004 | 缓存 | shared cache 只保存 published public body；Origin 先于 cache 校验，cache key 含 site/page/query/API/renderer/config/content version，CORS header 逐请求生成。 |
| NFR-SEC-005 | Egress | 所有可变 URL 通过统一 egress policy；若无法可靠控制 redirect/DNS rebinding/实际目标，则相应自定义 endpoint 默认关闭。 |
| NFR-SEC-006 | 供应链 | 冻结 lockfile、限制 install scripts、依赖审查、secret/SAST、SBOM、可验证 provenance、短期发布身份和 CDN SRI 进入发布门禁。 |
| NFR-ABUSE-001 | 防滥用 | 资源预算按 deployment/provider/site/actor/operation 预留与结算；每条 accepted comment 的 AI/R2/Queue/notification 放大可测且有硬上限。 |
| NFR-PRIV-002 | 数据权利 | processing inventory、DSR、retention、legal hold、provider transfer 和 deletion exception 均有 owner、deadline 和机器可验证状态。 |
| NFR-PRIV-003 | 事件响应 | 定义 SEV-0 至 SEV-3、kill switch、证据保全、breach assessment、客户/监管沟通和季度演练。 |
| NFR-REL-001 | 可靠性 | 外部副作用经 outbox + Queue；消费者幂等并配置 DLQ。 |
| NFR-REL-002 | 恢复 | 定义生产 RPO <= 24h、RTO <= 4h 的最低目标，并通过恢复演练验证。 |
| NFR-OBS-001 | 可观测 | 每个请求、事件、审核和投递可通过 request/event/delivery ID 关联，不记录正文和完整邮箱。 |
| NFR-A11Y-001 | 可访问性 | 核心流程通过 axe 自动检查和键盘/读屏人工检查。 |
| NFR-COMPAT-001 | 兼容 | 支持 evergreen 浏览器最近两个大版本；Node server entry 遵循当前 LTS；降级边界写入兼容表。 |
| NFR-DEV-001 | 工程 | TypeScript strict、可重复构建、锁文件、Changesets、契约和迁移测试全部进入 CI。 |

## 7. 核心业务规则

1. 页面、评论、投票、上传、配置和通知目标都必须可追溯到一个站点。
2. `siteKey` 是公开标识，不是授权秘密；CORS 只限制浏览器来源，也不是鉴权手段。
3. 评论创建成功只表示已持久化；返回的状态可能是 `pending`，客户端不得自行显示为公开。
4. 管理员修改评论必须保留原始 revision、操作者和原因。
5. 通知只对最终可见或策略明确允许的事件发送；状态翻转不能重复通知。
6. 用户删除请求和运营审计之间采用可说明的保留策略；审计记录不得保留已要求删除的正文副本。
7. AI 风险分数是证据之一，不是身份事实；默认不依据单个模型结果永久封禁用户。
8. `siteKey`、Origin、cache key、Turnstile、D1 bookmark 和公开 ID 都不是授权凭据；租户 scope 只能由验证后的站点/身份上下文生成。
9. 任何带 credential 或 consistency token 的读取都不能进入 shared cache；公共响应不得因作者身份显示 pending。
10. Rate Limit binding、普通 metric 和 Cache API 不能承担一次性 token、精确预算或计费正确性。
11. 恶意租户不能关闭部署级私网 egress、主动文件、recipient/fan-out、发信信誉和平台 suspension 控制。
12. 导入、恢复、回填、重渲染和审核规则重跑默认不触发历史外部通知。

## 8. 验收场景

### 8.1 纵向主流程

1. Owner 创建站点并加入两个允许来源。
2. 静态 HTML 使用 `<blua-comments>` 加载页面首屏评论。
3. 访客提交带图片的 Markdown 评论，按风险策略完成 Turnstile。
4. 评论和附件引用原子落库，返回 `published` 或 `pending`。
5. outbox 被 Queue 消费，回复对象和管理员收到恰好一次的逻辑通知。
6. 审核员在 Svelte 管理端看到上下文和风险原因，完成批量操作。
7. React SSR 示例首屏输出评论 HTML，hydration 后可回复且无重复请求。
8. 导出该站点，导入到空 staging 后评论数、线程、附件 manifest 和关键校验和一致。

### 8.2 必须覆盖的失败场景

- 重放同一评论请求、同一 Turnstile token 和同一 Queue message。
- 外部审核、Resend/SMTP/Telegram 超时或返回 429/5xx。
- D1 写成功但进程在 Queue send 前终止。
- 上传完成但评论创建失败；评论删除但 R2 删除暂时失败。
- 非允许来源、伪造 `Origin`、失效 bearer token、跨站点 ID 猜测。
- Markdown stored XSS、恶意 URL、超大图片、伪造 MIME、通知模板注入。
- 两个 Origin/actor/site 依次请求热 cache；带 guest/bearer/consistency 的 private 响应不得污染 public bootstrap/ETag/304。
- OAuth issuer mix-up、exact redirect/`postMessage` 错误、JWT alg/aud/iss/kid/rotation 和 refresh family replay。
- SVG/polyglot、像素/多帧炸弹、EXIF/GPS、SSRF redirect/DNS rebinding、外部头像 tracking。
- Unicode confusable/零宽/bidi/混合语言审核规避，report brigading 与审核员批量滥用。
- 多 POP/guest/site 并发触发 AI、R2、Queue、search/import 和 notification fan-out，hard budget/kill switch 仍生效。
- DSR 删除后从旧备份恢复；开放流量前删除、退订、封禁和 suppression 必须重新生效。
- npm/CI artifact provenance、依赖 install script、secret 进入 source map/tarball 和恶意 SDK 版本响应演练。
- D1 read replica 落后时的提交后读取。
- SDK 在 Node SSR 中 import、无 JavaScript 降级、暗色模式和窄屏布局。

## 9. 发布定义

- **MVP**：P0 需求全部满足，端到端主流程、安全/防滥用门禁和包含 deletion replay 的恢复流程通过，可供受控站点试用。
- **1.0 RC**：P1 功能完成，兼容矩阵、迁移、压测、安全评审和文档完成。
- **1.0 GA**：RC 观察期无 P0/P1 未知问题，SLO/安全告警有效，供应链 provenance、事件响应、回滚和恢复演练通过。
