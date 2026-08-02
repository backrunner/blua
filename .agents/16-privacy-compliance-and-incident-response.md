# 隐私、合规与安全事件响应

> 状态：Draft v0.1  
> 注意：本文是工程与运营设计，不构成法律意见。生产部署必须由适用地区的隐私/法律负责人确认角色、法律基础、通知时限和数据传输机制。

## 1. 设计目标

- 只收集评论、身份、审核、通知和安全运营所必需的数据，并为每个字段定义目的、保留和访问角色。
- 让访问、更正、导出、删除、限制处理、反对和申诉请求成为可验证、可恢复的 job，而不是人工执行零散 SQL。
- 保证公开评论可用性不要求公开邮箱、原始 IP、通知目标、社交 token 或 provider trace。
- 明确 Cloudflare、邮件、OAuth、Turnstile、AI/审核和 push provider 的数据流、地区与合同责任。
- 安全事件中快速止损、保全证据、确定影响范围并履行适用的客户/监管通知义务。
- 备份恢复后不会重新暴露已删除、已封禁、已退订或被判定高危的内容/目标。

## 2. 隐私角色与责任

Blua 同时支持托管和自托管，法律角色不能写死为单一结论：

| 场景 | 可能角色 | 工程责任 |
| --- | --- | --- |
| 官方托管，站点决定评论目的/政策 | 站点通常是 controller/business，Blua 运营方通常是 processor/service provider；平台安全用途可能形成独立责任 | DPA、subprocessor 清单、DSR 转交、租户隔离、平台级 abuse policy |
| 官方托管，Blua 独立决定全局防滥用用途 | 可能对该有限处理承担独立/共同责任 | 单独目的说明、最小跨站信号、保留和 opt-out/权利流程 |
| 自托管 | 部署者通常决定角色，Blua 项目是软件供应方 | 提供配置、文档、删除工具和安全更新；不宣称代替部署者合规 |
| 第三方 AI/邮件/push | provider 可能是 subprocessor 或独立 controller，取决于合同/用途 | provider registry 记录地区、保留、训练、DPA 与字段映射 |

生产前必须冻结 `deployment privacy profile`：运营实体、联系渠道、目标地区、适用法规、Cloudflare account/资源地区、每个 provider、默认保留、是否允许 AI 和是否处理特殊类别/未成年人数据。

## 3. 数据分类

| 等级 | 示例 | 访问/处理规则 |
| --- | --- | --- |
| Public | published 评论安全 HTML、display name、公开头像、页面统计 | 可公共缓存；仍需内容安全、删除和版本控制 |
| Internal | site ID、policy version、低敏感聚合、标准错误码 | 仅服务/成员角色；不放公开 DTO |
| Confidential | 邮箱、pending/rejected 内容、report/appeal、IP 派生值、通知 recipient、导出 | 最小角色、`private,no-store`、日志 redaction、保留上限 |
| Secret | session、guest capability、OAuth/provider token、webhook/device key、signing/envelope/backup key | 不回显；Worker secret 或 envelope；按用途/环境隔离和轮换 |
| Restricted safety evidence | doxxing、可信威胁、违法内容候选、敏感附件 | 隔离存储、默认不预览、专门权限、每次访问 reason + audit |

公开内容并非“无隐私”。评论可能含用户主动或他人恶意发布的个人信息，因此仍需要举报、遮蔽、删除和限制搜索/通知的能力。

## 4. Processing inventory

以下是 1.0 的最小处理活动清单。法律基础列是待部署者确认的候选，不是全局结论。

| 数据/字段 | 目的 | 来源 | 存储/接收方 | 默认保留方向 | 法律基础候选/权利说明 |
| --- | --- | --- | --- | --- | --- |
| Published comment、revision | 提供评论、编辑、线程和审核 | 评论者/导入 | Data D1、公开 cache | 站点存续；删除后 source 30 天内清除 | 服务履约/合法利益；可访问、更正、删除、导出 |
| Pending/rejected/spam | 审核、申诉、防重复垃圾 | 评论者/审核系统 | Data D1；选定 moderation provider | 默认 90 天以内，可更短 | 合法利益/安全；不公开，支持删除/限制 |
| Display name/website/avatar | 公开作者展示 | 评论者/OAuth | Data D1、R2 | 账号/评论生命周期 | 服务履约；URL/媒体需安全代理 |
| Email | guest 通知、账号身份、恢复 | 用户 | Better Auth/加密 actor 字段；邮件 provider | 账号/通知目的；删除或退订后最小 suppression | 服务履约/同意/合法利益，依用途确认 |
| Password hash/session/account | 管理登录、社交身份 | 管理员/provider | Control D1/Better Auth | 会话到期；账号关闭后按政策清理 | 强安全访问；不进入站点导出 |
| OAuth access/refresh token | 登录或明确的后续 provider 能力 | OAuth provider | Better Auth/加密存储 | 不需要后续能力则不长期保存 | 精确 scope；账号 unlink/revoke |
| Guest capability/token hash | 访客编辑、删除、投票 | API/SDK | Data D1；token 在宿主 origin | 默认 30 天并轮换/撤销 | 不用于跨站跟踪 |
| Raw IP | 短期诊断、攻击处置 | Cloudflare request | 默认不持久化；必要时加密安全事件 | 0 至 24 小时 | 仅安全必要；严格访问和自动删除 |
| IP prefix/device HMAC | 短期 velocity、防重复 | API | Data D1/abuse ledger | 默认 30 天以内，purpose-specific pepper | 不可跨用途/跨站还原；支持 pepper rotation |
| Turnstile token/result | challenge 验证 | 浏览器/Cloudflare | API 内存、最小消费记录 | token 不持久化；结果只留 reason/time | 不作为长期身份画像 |
| Moderation input/output | 垃圾/安全分类 | 评论/第三方/LLM | Data D1 最小 trace、provider | 跟随评论/feedback policy | provider 需记录地区、训练/保留选择 |
| Report/appeal | 用户安全、内容治理、公平复核 | reporter/作者/reviewer | Data D1、restricted evidence R2 | case 关闭后按类别/争议期，默认不永久 | reporter 身份不向 target 公开；可限制访问 |
| Notification target/delivery | 发送回复、提及、运营告警 | 用户/管理员 | 加密 D1、邮件/push provider | target 到撤销；delivery 默认 90 天 | 偏好、退订、suppression；不作营销 |
| Provider config/secret | 站点集成 | 管理员 | Control/Data D1 envelope、Worker secrets | 集成删除后密文清理，保留非敏感 audit | 只写不读 UI；每次解密受限 |
| Upload/EXIF | 展示附件 | 用户 | R2 quarantine/public derivative | 临时 24h；已附着跟随评论 | 原图默认不公开；EXIF/GPS 清除 |
| Import/export package | 可移植、恢复 | 管理员 | Private R2 | 默认 7 天下载窗口 | 短期 signed access；下载审计 |
| Audit/security event | 归责、检测、事件响应 | 系统/管理员 | D1、独立摘要 R2/日志 sink | audit 默认 365 天；按风险和法规配置 | 不复制正文/secret；访问受限 |
| Usage reservation/aggregate | 成本和防滥用 | 系统 | D1/DO/Analytics | 原子 reservation 短期；聚合按运营期 | 不作为用户画像或自动法律结论 |
| Backup | 灾难恢复 | D1/R2 | 独立 private R2 | 轮换周期 + 最大恢复窗口 | 加密、访问审计；删除通过 suppression ledger 延续 |
| Deletion/suppression marker | 防恢复复活、退订、封禁 | DSR/治理 | 独立 ledger + backup | 至少覆盖最长备份周期；必要 suppression 可更久 | 保存 HMAC/ID 和最小 reason，不保存已删正文 |

该 inventory 必须进入机器可读 schema/catalog。新增字段、provider、日志、metric 或导出项时，PR 必须声明 classification、purpose、retention、region、access roles、DSR behavior 和是否进入第三方。

## 5. Privacy-by-default 产品行为

### 5.1 Embed 与公共读取

- 公共 bootstrap 只含 public site/page/published thread；viewer、capability、作者 pending 和通知状态从 `private,no-store` overlay 获取。
- 公开 DTO 不返回邮箱、IP/HMAC、OAuth/provider ID、内部 actor relation、moderation trace 或管理 role。
- 头像默认使用用户上传的安全衍生图或本地 fallback。Gravatar/远程头像不得由访客浏览器直接请求；如启用，服务端代理并缓存，避免把页面 URL、IP 和阅读关系泄漏给第三方。
- 评论内远程图片默认不自动加载；允许时经 image proxy/re-encode 或由用户点击打开。禁止 tracking pixel、自动 link preview 和隐藏 beacon。
- SDK token 默认在 tab/session 范围保存，不进入 URL、analytics、错误上报、SSR HTML 或宿主可枚举的 DOM attribute。
- SSR serializer 转义 `<`、U+2028/U+2029 和 script closing sequence；私有 overlay 不序列化到共享 CDN 页面。

### 5.2 Admin 与 observability

- 列表优先显示 display name/状态，不显示完整邮箱、recipient、IP 或 secret；需要查看时做字段级权限、purpose 和 audit。
- 搜索 snippet 纯文本转义；默认不索引邮箱、notification target、reporter identity 或 restricted evidence。
- 日志在事件创建点 redaction，不能依赖日志平台后处理；Authorization、Cookie、token、正文、完整邮箱/IP、webhook URL 和 provider raw body禁止记录。
- 错误追踪采集 request/correlation ID、route group、error class 和低基数状态；用户输入只记录长度/hash/标准 reason。
- 产品 analytics 默认无跨站用户标识。site/actor 高基数调查数据使用访问受控的 security store，并有短 retention。

### 5.3 AI 与 provider

- 站点管理员能看到启用 provider 后会发送哪些字段、接收地区、保留/训练选择和故障降级。
- 默认只发送 `risk_text` 的必要片段、语言、链接事实和粗粒度上下文，不发送邮箱、IP、通知目标、隐藏备注或完整 thread。
- Provider config 必须能按 region/privacy profile 禁用；不能因为主 provider 不合规就静默 fallback 到另一地区。
- 第三方 response 只保留标准 label/score/usage/model/version/error；原始 response 仅在必要且有受限 retention 的诊断模式保存。
- 使用生产评论做模型训练、长期 benchmark 或人工标注外包是新的处理目的，需要单独评审、合同、notice 和数据集删除机制。

### 5.4 邮件 provider 可观测性

- Cloudflare Email lifecycle event subscription 会把 recipient、subject、sender 和 SMTP detail写入专用 Queue。consumer 只按 event/message ID更新标准 outcome/suppression，立即丢弃 PII/raw detail；专用 DLQ 采用同等限制和最短保留，不能流入普通事件总线。
- 日常只查询 `emailSendingAdaptiveGroups` 聚合且不使用 `envelopeTo` 维度。约 31 天的 `emailSendingAdaptive` individual dataset包含 recipient、subject、message/error detail，只能通过受限、审计、最小时间窗的 break-glass 流程访问，不复制到 Blua analytics/log。
- Cloudflare 当前为新 sending domain 默认开启 Email preview，约 7 天保存 HTML/text/headers/attachments/raw message。production onboarding 后立即关闭并持续 drift detection；临时诊断启用需要 privacy/security owner、incident ID、expiry和关闭验证。
- Provider-side suppression、analytics和preview是 DSR/retention inventory 的外部步骤。Cloudflare account suppression 可能因 bounce/complaint继续保留完整地址且影响同 account 所有用途；Blua只能保存HMAC marker并记录 provider exception/期限，不能向数据主体承诺已删除 provider为反滥用保留的最小记录。

## 6. 数据主体请求（DSR）

### 6.1 请求入口与归属

- 每个站点隐私页面显示 controller/部署者联系信息和 Blua 托管方适用的处理者联系渠道。
- 平台先定位 deployment/site 和角色；属于站点 controller 的请求安全转交并记录 SLA，不让请求者在多方之间反复猜测。
- 请求状态：`received -> identity_pending -> scoped -> executing -> review -> completed | denied`，拒绝需要标准 reason 和申诉/投诉渠道。
- 法律时限由 deployment privacy profile 配置并由 deadline alert 跟踪；代码不假设全球统一期限。

### 6.2 身份验证

- 登录用户使用 fresh session；高风险导出/删除要求 TOTP。
- guest 优先使用原 capability；丢失时可向原评论邮箱发送一次性验证链接，但不能因为知道邮箱就接管全部同邮箱评论。
- 请求额外身份证件必须是最后手段、有明确依据和极短 retention；普通评论删除不默认收集政府证件。
- 验证信息与请求材料本身按 Confidential 处理，不放普通 audit/log。

### 6.3 Access/portability

导出包括请求者自己的 profile、comments/revisions（政策允许部分）、preferences、notification targets 的安全描述、report/appeal 状态和处置记录。必须排除：

- 他人的邮箱、reporter 身份、内部 security signals、provider secret、完整审核员私人备注。
- 可用于绕过检测的精确规则/信誉权重。
- 不属于请求 site/actor 的共享 thread 数据；公共上下文以链接/公开投影提供。

导出 JSON/JSONL 有 schema version、manifest、checksum、生成时间和 expiry；下载 URL 单次/短期、`private,no-store`，访问写 audit。

### 6.4 Correction/restriction/objection

- 可更正 display name、website、notification preference；评论更正产生 revision，不篡改原 audit。
- 争议处理期间可将内容转 pending/restricted processing，暂停 AI 重处理和外部通知，同时保留解决争议所需最小数据。
- 对非必要 analytics/模型改进的 objection/opt-out 不应阻止核心评论和安全防护；平台需区分必要 security processing 与可选产品 analytics。

### 6.5 Deletion protocol

删除是跨系统 workflow，不是单表 `DELETE`：

1. 验证 actor、site、scope 和 legal hold；生成 stable deletion request ID。
2. 立即撤销 session/guest token/notification target，公开内容转 tombstone 或隐藏。
3. 在同一业务 batch 写 `deletion_ledger`、outbox 和实体删除状态；ledger 不复制正文。
4. 清除/匿名化 D1 profile、source/revisions、report/appeal 中非必要 PII；有回复的 thread 保留最小无身份 tombstone。
5. 删除 R2 原图/衍生图、avatar、未过期 export/import 和 moderation raw artifact；幂等处理对象不存在。
6. 删除/重建 FTS、cache、analytics projection、notification inbox/delivery recipient snapshot。
7. 向支持删除 API 的第三方 provider 发起删除；不支持时记录合同保留与预计到期。
8. 完成 verification query，记录每个 system 的 count/status/error，不记录被删正文。
9. 未完成项进入有 owner 的 retry/exception queue；不能向用户假称已全部完成。

需要继续阻止邮件或攻击者的 suppression 记录只保存 purpose-scoped HMAC、scope、reason class 和 expiry。不得以“防滥用”为由永久保留完整邮箱、IP 或已删评论。

## 7. Retention 与 legal hold

### 7.1 Retention hierarchy

1. 法律/合同最低要求（经法律负责人确认）。
2. 部署级最大保留上限。
3. 站点可在上限内选择更短期限。
4. 数据类别默认期限。
5. 个案 legal hold，只覆盖明确 scope 和期限。

任何站点设置不得突破部署级 privacy maximum。`retain forever` 不是默认选项；需要显式理由、owner 和定期复核。

### 7.2 Enforcement

- 每日 retention job 按 shard、category、cursor 分批执行，记录 eligible/deleted/failed counts 和 oldest overdue age。
- 清理顺序先 public/cache/index，再正文/PII，最后无 PII tombstone/aggregate；对安全内容可先 quarantine 再按专门 policy 清理。
- legal hold 包含 case ID、scope、authority、created/expires/reviewer；到期自动提醒，不静默永久延长。
- 任何 job replay 幂等；失败不会重发通知或恢复 public visibility。
- retention backlog 和删除 exception 是告警，不只在 dashboard 显示。

### 7.3 Backup 与删除

备份不可为单个 DSR 原地修改时：

- 备份有固定最大寿命、加密、受限访问，并且不用于日常查询。
- `deletion_ledger`、unsubscribe/suppression、banned malicious hash 作为独立小型恢复覆盖集，与数据库备份分开且至少同等可靠。
- 恢复到新资源后保持网络隔离/maintenance mode，先恢复 ledger，再重放删除、visibility 和 suppression，然后重建 cache/index。
- verification 比较 request IDs/counts，并抽样确认已删除 actor/comment/object 不可通过公共、owner、search、asset 或 export 路径访问。
- 完成 privacy/security sign-off 后才切换 production binding；任何未应用项阻塞开放流量。

## 8. Subprocessor、数据驻留与跨境传输

### 8.1 Registry

每个外部服务记录：

- provider/legal entity、用途、发送字段、数据主体类型。
- processing/storage region、可能的 onward subprocessors。
- retention、training/default opt-out、security/DPA 链接。
- transfer mechanism（如适用）、合同 owner、review/expiry date。
- API endpoint allowlist、credential owner、删除/导出能力、breach contact。

Cloudflare Workers、D1、R2、Queues、Turnstile、Email Service（含 account suppression、event subscription、GraphQL individual/aggregate data 和 Email preview），以及 Resend/SMTP host、OAuth、Discord、Telegram、Bark、AI/审核 provider 均必须进入 registry。仅仅“运行在 Cloudflare”不能自动形成应用层数据驻留保证；资源 location、流量路径、日志和每个第三方都要实际验证。

### 8.2 Change control

- 新增 provider 或地区属于 privacy/security review item；不能通过任意 URL 配置绕过 registry。
- subprocessor 重大变化按合同/政策提前通知适用客户，并提供必要的 objection/migration 路径。
- region failover 不得把数据静默移到未批准地区；不可用时 fail closed 到 pending/本地规则，而不是跨区 fallback。
- 自托管文档说明部署者负责选择资源地区和第三方；默认配置仍采用最小传输。

## 9. 合规触发矩阵

| Framework/场景 | 何时关注 | 必须落到工程/运营的事项 |
| --- | --- | --- |
| GDPR/UK GDPR | 向相关地区个人提供服务或监测行为 | controller/processor 角色、记录处理活动、DPA、权利、DPIA 触发、跨境机制、breach 评估 |
| Singapore PDPA | 新加坡组织收集/使用/披露个人数据 | 通知/同意或例外、目的限制、保护、保留、访问/更正、跨境保护、DPO/事件评估 |
| CCPA/CPRA | 达到适用门槛并处理加州 consumer 数据 | notice、access/delete/correct、service-provider 合同、sale/share 判定、敏感信息限制 |
| 中国 PIPL/数据本地化规则 | 面向中国境内个人或达到相关跨境/重要数据条件 | 单独同意/法律基础、敏感信息、境内代表/本地化和跨境机制专项法律评估 |
| 未成年人 | 服务面向儿童或明知收集儿童数据 | 年龄/监护人策略、默认高隐私、禁画像/非必要 AI、快速安全升级、专门 DPIA/法律评审 |
| 医疗/金融/雇佣等高敏感社区 | 评论可能系统性包含特殊类别/受监管数据 | 禁止默认公开/AI 传输、严格 access/retention、专门合同/加密/审核、可能不适合通用托管版 |

具体适用性和通知时限由法律负责人维护的 `compliance profile` 决定。代码提供字段、deadline、hold 和 evidence，不自行宣称“GDPR compliant”等无条件结论。

## 10. Tamper-evident audit

### 10.1 Entry design

高风险 audit entry 至少包含：sequence、deployment/site、actor/session class、action、resource type/ID、before/after 字段级摘要、reason、request/correlation ID、policy/config version、timestamp 和 previous hash。禁止保存 secret 或完整敏感正文。

```text
entryHash = SHA-256(previousHash || canonicalJson(entryWithoutHashes))
```

- 每个 control/data shard 独立单调 sequence/hash chain，writer 通过唯一 domain port 追加。
- 每日/固定 entry 数生成 checkpoint：first/last sequence、head hash、count、gap summary、environment 和 schema version。
- checkpoint 使用与业务 signing/envelope key 分离的 audit key 签名，写入独立 private R2 prefix，并发送到不同权限的日志/对象 sink。
- R2 对 checkpoint/备份摘要启用 Bucket Lock 的保留规则，阻止指定期间覆盖/删除；权限上将业务 Worker 与 bucket policy 管理分开。
- 定时 verifier 从上一个可信 checkpoint 重算链、检查 gap/重复/clock anomaly，并告警。

这是 **tamper-evident**，不是绝对不可篡改：同时控制应用、audit signing key、R2 管理权限和外部 sink 的攻击者仍可伪造未来记录；Bucket Lock 也不替代独立权限、签名和监控。文档/UI 不得使用“immutable audit”作无条件承诺。

### 10.2 Access

- 普通 Moderator 只能看与自己操作/站点相关的非敏感 audit；不能删除或改变保留。
- Platform security 读取跨站 security event 需要 purpose 和审计，默认不显示评论正文。
- 导出 audit 需要 fresh MFA、明确时间/site/action filter、短期下载和双人批准（高范围时）。

## 11. Incident classification

| Severity | Blua 定义 | 例子 | 初始响应目标 |
| --- | --- | --- | --- |
| SEV-0 Critical | 正在发生的系统性跨租户/密钥/供应链 compromise，或高概率现实严重伤害 | signing root 泄漏、恶意 SDK 发布、公共 cache 泄漏大量 pending、CSAM/可信迫近威胁处理失控 | 立即 paging；授权人员可先启 kill switch，持续指挥 |
| SEV-1 High | 单租户完全接管、stored XSS、重大恶意发信、确认 PII 泄漏或不可恢复数据风险 | owner session 接管、SSRF 取到内部数据、删除 ledger 未应用的 production restore | 快速 paging 与 incident commander，冻结相关路径 |
| SEV-2 Medium | 影响有限、无确认敏感泄漏但需要跨团队处置 | 单 provider token 泄漏且已隔离、report queue 严重超时、单站 DoW | 工作时段/值班响应，时限内修复和复盘 |
| SEV-3 Low | 无安全边界突破的异常或 near miss | 被阻止的探测、测试环境 secret 误配且不可达 production | 正常队列，保留趋势和预防项 |

实际级别取最高的 confidentiality、integrity、availability、用户安全、法律/信誉影响，并随证据上调或下调。未知影响不自动定低级。

## 12. Incident response lifecycle

### 12.1 Roles

- Incident Commander：决策、时间线、资源和交接。
- Technical Lead：调查、containment、修复与验证。
- Security/Privacy Lead：证据、影响数据、威胁与 breach assessment。
- Trust & Safety Lead：内容伤害、举报/申诉、用户安全处置。
- Communications/Legal：客户、provider、监管/执法沟通；小团队可兼任但需明确身份。
- Scribe：只记录必要事件事实、决策和 evidence ID，不复制 secret/敏感正文到普通聊天。

### 12.2 Phases

1. **Detect/Triage**：创建 incident ID、严重度、影响假设、owner；保护原日志/对象和 audit checkpoint。
2. **Contain**：撤销 session/token/key、启精确 kill switch、隔离 site/provider/route、停止 purge/retention 等可能毁证任务。
3. **Investigate**：建立 UTC timeline，查询 request/event/delivery/audit IDs，确定首次/最后活动、数据类别、租户/用户和第三方。
4. **Eradicate**：修复根因、轮换完整 credential family、移除恶意 artifact、补 migration/data repair 和回归测试。
5. **Recover**：staging 验证后渐进恢复；监控复发；缓存/SDK/Queue 等非即时回滚面分别处理。
6. **Assess/Notify**：由法律/隐私负责人按地区和合同判断是否、何时通知 regulator、客户、用户、provider；记录决定和事实依据。
7. **Review**：无责复盘、TM/测试/runbook 更新、owner/date；验证 action 真正关闭。

## 13. Required runbooks

### 13.1 Cross-tenant read/write 或 cache leak

- 立即禁用相关 route/cache、切 public reads 到 primary/no-store 或 maintenance response；不要只 purge 一个 POP。
- 保存 cache key/header 样本、部署 version 和访问日志；定位 site/origin/viewer/pending 是否进入缓存。
- 查询受影响 object/site/request 范围，撤销暴露 capability/token；必要时强制 renderer/config/content version bump。
- 修复 scope/cache invariant，运行全 endpoint tenant matrix 后再渐进恢复。

### 13.2 Secret/session compromise

- 确定 secret 类型与 blast radius；先撤销/轮换，不在普通日志/issue 粘贴值。
- signing key compromise 需拒绝旧 `kid`/token family；envelope key compromise 需重加密并轮换 provider credential；OAuth/provider key同时在上游撤销。
- Better Auth session compromise 撤销 server state并绕过 cookie cache；检查 owner/MFA/recovery 变更和导出。
- 搜索使用痕迹、不是搜索 secret 明文；更新 secret scan pattern 和最小 binding。

### 13.3 Stored XSS 或恶意 SDK artifact

- 关闭受影响 renderer/feature/CDN version，设置严格 CSP/kill switch；保留 hash，不在浏览器打开 payload。
- 若是 SDK 供应链，撤销 npm release token、deprecate/阻断版本、发布校验过的修复和宿主缓解说明；不能假设所有网站立即升级。
- 批量重渲染前用新 sanitizer shadow 检查，防止 job 再触发通知或公开危险内容。

### 13.4 Malicious tenant/outbound campaign

- site outbound kill switch、provider suppression 和域名/recipient 隔离；保留 inbox，不删除评论证据。
- 通知 provider、邮件信誉团队和受影响客户按事实协调；禁止攻击者继续 provider test/fallback。
- 评估 shared sender/domain/credential 是否需要轮换或临时隔离其他租户。
- 若使用 Cloudflare Email，按 account-level suppression/quota评估 blast radius；production preview保持关闭，只有事件调查批准后才最小时间窗查询 individual event，不能为取证无界开启正文预览。

### 13.5 Doxxing、可信威胁或高度受限内容

- 立即阻止公开/通知传播，隔离附件，最小化可见 reviewer；不要在 Slack/issue 复制内容。
- 按专业 policy 升级 Trust & Safety/法律；是否联系紧急服务/执法由有权限人员根据地点和可信度决定。
- 保全必要 hash、时间、actor/site 和访问链；按法定流程处理，不无限保留全部内容。

### 13.6 Backup key loss/data corruption/admin lockout

- 区分“密钥不可用”与“数据损坏”；停止覆盖最后可用备份和自动 rotation。
- 使用双人 break-glass 取得短期恢复权限，所有命令/资源目标精确记录；不得直写 Better Auth password hash。
- 恢复到新资源，先执行 schema/row/object/audit 验证和 deletion/suppression replay，再切 binding。
- 演练必须覆盖“所有 owner TOTP/设备丢失”和“backup encryption key current/previous 均验证”。

## 14. Breach assessment 与沟通

每次潜在 personal-data breach 记录：

- 发生/发现时间、持续时间、原因和是否仍在发生。
- 数据类别、敏感度、加密/可用性、记录与数据主体数量范围。
- 受影响站点/地区、儿童/高风险人群、身份盗用/骚扰/财务/人身风险。
- containment、恢复、后续保护和仍未知事项。
- 各法规/合同通知阈值、时限、责任方与作出决定的人。

外部沟通只陈述已知事实、影响、用户可采取动作和下一更新时间；不虚假保证“没有数据泄漏”，也不泄露利用细节、其他租户或攻击内容。所有模板预先准备但由 incident/legal owner批准。

## 15. Resilience 与特殊失败

### 15.1 管理员全部锁死

- 至少两个 owner、各自 TOTP；break-glass credential离线分片/保管并季度验证。
- 恢复必须通过 Cloudflare Access/运维身份、双人批准、短 expiry 和 source restriction。
- 使用 Better Auth 支持的 server/admin API 重置；禁止直接写 hash/account/session 表。
- 成功后撤销 break-glass、强制 owner 重设 MFA、检查所有 security-critical audit。

### 15.2 备份密钥丢失

- backup key 与业务 envelope/signing key 分离；current/previous 加密版本均有定期 decrypt test。
- escrow 访问需要双人且不会把完整 key 放入 ticket/log；记录 key version 和验证 checksum。
- 无法解密的备份不能计入 RPO；backup freshness dashboard 必须使用最近一次成功 restore/decrypt evidence，而非仅 object timestamp。

### 15.3 恢复后 suppression 失效

- 恢复 pipeline 默认 maintenance mode；若 deletion ledger/notification suppression/banned site/actor 任一无法加载，fail closed 不开放 public/notification traffic。
- 重放后生成 `restored`, `suppressed`, `missing`, `conflict` counts；所有 conflict 人工处置。
- 外部 provider delivery 不从备份的 `queued/sending` 状态直接重发；先 reconcile 或标记需要人工批准。

## 16. Governance 与验证证据

- 每季度审查 data inventory、retention、subprocessor、region、DSR exception 和 incident contact。
- 每半年做 tabletop：跨租户 cache leak、signing key/SDK 供应链、恶意租户发信、doxxing/威胁、admin lockout 各轮换覆盖。
- 每季度真实恢复到新资源，并验证 deletion/suppression replay、backup decrypt、audit digest 和不重发通知。
- 每个事件/near miss 更新 [14-security-threat-model.md](./14-security-threat-model.md)、[15-abuse-and-trust-safety.md](./15-abuse-and-trust-safety.md) 和 [17-security-verification-plan.md](./17-security-verification-plan.md)。
- 发布证据保存 build/deploy version、测试报告、approver、exceptions 和 expiry；不保存测试 secret 或生产 PII fixture。
