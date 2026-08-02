# 通知系统设计

## 1. 目标

通知系统把评论领域事件转换为站内、邮件和推送投递。它必须：

- 不阻塞评论写入。
- 在 Queue 至少一次投递下保持逻辑幂等。
- 支持站点、管理员和评论者偏好。
- 对 provider 的限流、超时、部分成功和未知结果可恢复。
- Blua 自己生成的 Queue payload 不携带用户内容、邮箱或 provider secret；若 provider lifecycle event 不可避免地包含 PII，则进入独立受限 Queue，消费时立即最小化且绝不复制到普通日志。
- 让管理员能测试配置、观察失败并安全重放。
- 对每事件 recipient/channel/Queue 放大设硬上限，并在发送前取得持久预算；provider、站点或平台可立即停止外发而不丢评论。
- 防止恶意租户把共享邮件/push 基础设施用于垃圾、钓鱼、骚扰或损害其他租户信誉。

## 2. 事件与收件人

| 事件 | 默认收件人 | 默认渠道 |
| --- | --- | --- |
| 新 published 评论 | 配置接收新评论的管理员/审核员 | email + configured push |
| 新 pending 评论 | 配置接收待审的审核员 | inbox + configured push |
| 评论回复 | 父评论作者 | inbox + email + configured user push |
| 提及 | 被提及 actor | inbox + email + configured user push |
| 审核通过 | 原评论作者（可选） | inbox + email |
| 审核拒绝/删除 | 原评论作者（站点策略允许时） | inbox + email |
| provider/queue degraded | platform owner/站点管理员 | admin health + configured push |

去重/抑制规则：

- 不给回复者自己发送“收到自己的回复”。
- 同一新评论同时触发 reply 和 mention 给同一人时按 policy 合并。
- pending 内容默认不发普通 reply/mention 通知，待发布后再发。
- 状态在 publish/pending 间重复翻转时，`notification policy state` 防止重复首发。
- 已删除/封禁 actor、退订渠道、mute thread/page/site 的收件人被排除。
- 管理员是否接收 pending、新评论和噪声事件按成员偏好配置。
- recipient 只来自当前 site 的结构化 actor/membership/已验证 target；评论文本中的邮箱、chat ID、webhook、role mention 不能直接成为收件人。
- 先合并/去重 unique recipient，再执行每事件 recipient、每 recipient channel 和总 delivery hard cap；被 cap 的部分记录聚合 reason，不逐条放大告警。

## 3. 处理流程

```text
comment/status event
  -> planner consumer
     -> load current comment/page/actors/preferences
     -> determine and deduplicate recipients and channels
     -> apply site trust/suppression/fan-out caps
     -> atomically reserve outbound usage
     -> insert inbox rows + delivery rows with unique dedupe keys
     -> emit notification.planned.v1
  -> delivery consumer
     -> load delivery + current provider config
     -> render channel template
     -> send with idempotency key when supported
     -> mark provider_accepted | retryable | permanent_failed | unknown
     -> reconcile optional provider lifecycle outcome
```

planner 与 provider delivery 分离，避免一个慢 provider 阻塞其他渠道，也避免重试时重新计算收件人导致行为漂移。

## 4. Delivery 状态机

```text
execution_status:
planned -> queued -> sending -> provider_accepted
                         |-> retry_scheduled -> queued
                         |-> permanent_failed
                         `-> unknown -> reconcile/retry with same logical key

planned/queued after max attempts -> dead_lettered
planned -> suppressed | budget_denied | site_suspended

provider_outcome (when supported):
pending -> deferred -> delivered
                    `-> bounced | rejected | failed | complained
```

状态更新使用 expected version，防止多个 Queue consumer 同时发送。`sending` lease 有过期时间，Worker 终止后可重新获取。`provider_accepted` 只表示 provider 接收了提交，不等于到达收件箱；没有 lifecycle receipt 的 provider 将 `provider_outcome` 标记为 `unavailable`，UI 和 SLI 不能把它伪装成 `delivered`。

### 4.1 Dedupe key

```text
sha256(siteId | eventId | recipientKey | channel | templatePurpose)
```

- 数据库 `UNIQUE(dedupe_key)` 是最终防线。
- provider 支持 idempotency header 时使用相同稳定 key。
- 手工“重试”沿用原 delivery/key；手工“再次发送测试”创建新的 test event ID。
- import、restore、backfill、rerender 和 moderation replay 的 event 默认 `suppressNotifications=true`；缺失该来源语义时 consumer fail closed，不发送历史通知。

## 5. Queue 与重试

- Blua 生产的 Queue message 使用 JSON、只带 delivery ID 和 schema version，不携带 secret、正文或 recipient。Cloudflare Email lifecycle 等上游原生事件必须使用独立 Queue 和独立 schema，消费后只保留 provider/event/message ID、标准 outcome/reason 和时间。
- 每条 message 独立 try/catch，显式 ack/retry。
- 429 尊重合法 `Retry-After`，并加 jitter。
- network timeout、408、429、5xx 通常可重试；无效目标、认证失败、模板/schema 错误通常永久失败并告警。
- 延迟使用指数退避并受 Queue 最大 delay 约束，例如 30s、2m、10m、1h、6h、12h。
- 主队列配置最大重试和 DLQ；DLQ consumer 记录 `dead_lettered` 后 ack，避免 DLQ 自身无限循环。
- provider credential 修复后，管理员可按精确筛选批量重放 permanent/DLQ delivery。
- 重放前重新检查 site trust、recipient suppression、target ownership 和 hard budget；修复 credential 不是绕过当前退订/封禁的理由。
- Queue 重试与 provider fallback 共享同一逻辑 delivery budget；结果为 `unknown` 时先 reconcile，不立即换 provider双发。

## 6. 模板系统

### 6.1 模板模型

```ts
interface NotificationTemplateModel {
  site: { name: string; url?: string };
  page: { title: string; canonicalUrl?: string };
  comment: { id: string; excerpt: string; safeUrl: string };
  actor: { displayName: string };
  recipient: { displayName?: string; locale: string };
  action: { label: string; url: string };
}
```

- model 不包含原始 HTML、secret、IP 或完整 provider response。
- excerpt 从 `plain_text` 生成并有长度上限。
- action URL 由服务器根据已验证 canonical URL/管理 URL 生成。
- 模板不接受评论提供的 image/icon/avatar URL；需要媒体时只引用 Blua 安全衍生对象或内嵌受控资产，避免 tracking/SSRF。
- HTML、plain text、Discord Markdown、Telegram HTML/MarkdownV2、Bark 文本分别转义，不复用一个 escaping function。

### 6.2 邮件模板

- 纯 TypeScript typed renderer 同时生成 `subject/html/text`，避免运行时携带重量级 Node-only 模板编译器。
- 所有邮件同时提供 HTML 和 text。
- inline CSS 在 build/test 阶段验证；不使用客户端脚本、表单或远程 tracking pixel 默认值。
- 租户不能覆盖 platform/From 品牌或构造看似来自其他站点/Blua安全团队的 subject/sender；自定义模板是受限 token + 文本，不接受任意 HTML。
- locale catalog 与 SDK 共享术语但不共享浏览器 bundle。
- 模板版本进入 delivery，重试默认使用原版本保证可重复；安全修复可强制最新版本。

### 6.3 退订与偏好

- reply/mention/new-comment 可按站点和渠道关闭。
- 邮件包含签名、短范围的偏好 URL，不暴露 user ID/email。
- 支持 `List-Unsubscribe`/`List-Unsubscribe-Post` 的 provider 能力时启用。
- 密码重置、安全告警等必要身份邮件不受评论通知退订影响。
- 退订/suppression 的 purpose 分离；评论通知退订不能阻止必要安全邮件，安全邮件也不能被用来发送评论/营销内容。

## 7. Email Provider

统一接口：

```ts
interface EmailProvider {
  send(message: EmailMessage, context: DeliveryContext): Promise<ProviderResult>;
  healthCheck?(): Promise<HealthResult>;
}
```

### 7.1 Resend

- 在 Worker 使用 HTTPS API/官方兼容 SDK；API key 使用 encrypted site secret 或 deployment secret reference。
- `Idempotency-Key` 使用 delivery dedupe key（以当前 Resend API 能力为准）。
- 解析 provider message ID、429、validation、bounce/suppression 等标准错误。
- 域名必须先验证；管理端测试不能使用虚构收件人损伤信誉。
- Webhook 回执属于 1.0 后续增强；接入时必须验签、去重并更新 delivery/bounce 状态。
- 托管站点需完成 domain/site verification 和 probation；未验证站点只能使用 sink/allowlisted test recipient，不能借共享 sender 外发。

### 7.2 SMTP

Cloudflare Workers 可通过 `cloudflare:sockets` 建立 outbound TCP；平台禁止连接 SMTP port 25。实现规则：

- 支持明确配置的 465 implicit TLS 或 587 STARTTLS；是否可达在 M0 对目标 provider 做真实 spike。
- 使用 Worker-compatible SMTP adapter；不能假设 Node `net`/`tls` 库在 isolate 中等价可用。
- socket 只能在 request/queue handler 内创建，不保存在模块全局。
- 连接、banner、EHLO、STARTTLS、AUTH、MAIL/RCPT/DATA 每阶段均有 timeout 和响应码验证。
- 默认要求 TLS 和证书验证；不提供“忽略 TLS 错误”生产开关。
- envelope sender、From、Reply-To 分开校验；防止 CRLF header injection。
- 一次 delivery 一个明确 transaction；连接复用只有经过 runtime 压测后才启用。
- SMTP 在 DATA 后网络中断可能结果未知；使用本地 `unknown` 状态并按站点容忍度重试，文档说明可能产生极少重复。

如果目标 SMTP 只开放 port 25，则该 provider 在 Workers 上不可用，应选择 465/587、Resend 或 Cloudflare Email Service。

### 7.3 Cloudflare Email Service

以下结论按 2026-08-01 的官方文档校准，发布时仍需重查当前 API、限制和 account 可用性。

#### 7.3.1 Binding 与发送边界

- 使用 `send_email` binding 和 structured `env.EMAIL.send(...)`，Worker 内无需 API key；binding 只存在于 jobs Worker，类型由 `wrangler types` 生成，禁止手写 `SendEmail`/`Env`。
- `from` 域名必须先完成 Email Sending onboarding。production binding 配置 `allowed_sender_addresses` 最小 allowlist；staging 或本地 remote binding 配置 `allowed_destination_addresses`，只允许真实受控测试地址。默认 local simulator 不真实发送，`remote: true` 会真实外发，必须显式 opt-in。
- binding 是 deployment/account 级资源。站点只能选择平台 registry 中已批准的 from address，不能从请求、模板或站点自由文本构造 sender，也不能动态创建 binding。
- 虽然 API 支持最多 50 个 `to/cc/bcc` recipient，Blua 每个逻辑 delivery 固定一个 `to` 且不使用 `cc/bcc`，以保证 recipient 隐私、逐目标 suppression、预算、重放和结果归因。
- 评论通知默认不支持附件。官方当前一般发送上限为 5 MiB，只有 verified destination 才可达 25 MiB；这些是平台上限，不是 Blua 内存预算。即使未来开放附件，也使用更低的产品 hard cap、类型 allowlist 和部署环境实测。
- 该服务只用于 transactional email，不用于营销、newsletter 或租户自定义群发。

#### 7.3.2 接受、回执与错误映射

`send()` 成功只返回 `messageId`，本地进入 `provider_accepted`，不能直接标记 `delivered`。启用 Cloudflare Email Sending event subscription 后，按 sending domain 把 `message.delivered/deferred/bounced/failed/rejected/complained` 投递到专用 Queue：

- consumer 以 Cloudflare `eventId` 去重，以 account + `messageId` 关联 delivery，并验证 expected account ID、zone ID、domain、schema version 和允许的状态转换；找不到关联时隔离/聚合告警，绝不能按 recipient 或 subject 猜测归属。
- `deferred` 表示 Cloudflare 自己仍在重试 soft bounce，Blua 不创建新的发送；`bounced/rejected/complained` 是 terminal，并更新本地 purpose/provider scope suppression 和站点信誉。
- provider event 含 sender、recipient、subject、SMTP response 等 PII/内容派生字段。在 Blua 可控存储中，原始 event 仅进入专用 Queue/DLQ 的最短可行 retention；consumer 不把这些字段复制到 delivery、普通日志或告警，DLQ 需要同等访问控制与自动过期。Cloudflare 自身 analytics/preview 的额外副本按下一节单独治理。
- event subscription 是至少一次数据流，`eventId` UNIQUE 和状态机 expected version 是最终幂等防线。它改善结果对账，不使邮件发送变成 exactly-once。

Workers binding 错误映射：

| Error | Blua classification | 处理 |
| --- | --- | --- |
| `E_RECIPIENT_SUPPRESSED` | `suppressed` | 同一逻辑通知不重试、不切 fallback；写不可逆 recipient HMAC 的 provider-account/purpose suppression，避免绕过投诉/退订 |
| `E_RECIPIENT_NOT_ALLOWED` | `permanent_config` | 暂停 target/test，检查环境 destination allowlist，不向用户泄露 allowlist |
| `E_SENDER_NOT_VERIFIED`、`E_SENDER_DOMAIN_NOT_AVAILABLE` | `provider_config` | 打开 provider circuit、告警并停止该 sender；重试不能修复 onboarding |
| `E_VALIDATION_ERROR`、`E_FIELD_MISSING`、`E_TOO_MANY_RECIPIENTS`、`E_TOO_MANY_ATTACHMENTS`、`E_CONTENT_TOO_LARGE`、`E_HEADER_*` | `permanent_payload` | 不重试；阻塞有缺陷的模板/config 版本并保留无 PII reason |
| `E_RATE_LIMIT_EXCEEDED` | `retryable_rate` | 有界指数退避+jitter，服从本地 reservation/circuit，不无限重试 |
| `E_DAILY_LIMIT_EXCEEDED` | `provider_quota_blocked` | 暂停到已知 quota window/人工恢复，触发 provider fallback readiness 告警，不逐条重试放大 Queue |
| `E_DELIVERY_FAILED` | `delivery_failed_or_unknown` | 结合 lifecycle event/标准错误判定；SMTP 拒绝可能永久，不能盲目 fallback 双发 |
| `E_INTERNAL_SERVER_ERROR` | `retryable_or_unknown` | 无明确未接受证据时先 reconcile；有界重试并由 circuit breaker 限制 |

#### 7.3.3 Suppression、可观测性与隐私

- Cloudflare 自动 suppression 是 account 级共享状态；一个租户造成的 hard/repeated soft bounce 或 complaint 可能影响同 account 的其他租户，且同一逻辑评论通知不能通过切换到 Resend/SMTP 绕过。Blua 写入 `provider_account + purpose + recipient HMAC` suppression，不向站点暴露“该邮箱是否在 Cloudflare account 中”的 oracle。用户主动触发的身份/恢复邮件是另一 purpose，不是该评论 delivery 的 fallback。
- 身份、密码恢复和安全告警不能只依赖与评论通知相同的 account-level suppression 边界。生产托管版为 identity/security 与 tenant comment notification 使用不同 provider account，或为必要身份邮件选择独立 provider；仅分 sending domain 不足以隔离 account suppression。
- Email Sending onboarding 会配置/管理发送所需的 bounce MX、SPF、DKIM 和 DMARC 记录；上线仍需实际验证 DNS、SPF/DKIM/DMARC alignment、DMARC policy 和投递测试，不能把 onboarding success 当作最终证据。
- 新 sending domain 的 Email preview 默认开启，约保留 7 天 HTML/text/header/attachment/raw message。production onboarding 后必须立即关闭并由 drift check 验证（有受支持 API 时自动检查，否则保留 dashboard 审批证据）；临时启用只用于批准、限时的 incident，结束后关闭并记录 provider-side retention 例外。
- GraphQL `emailSendingAdaptiveGroups` 默认只查询 date/status/sendingDomain/errorCause 等聚合维度。`emailSendingAdaptive` individual events 含 recipient、subject、message ID 和 error detail，保留约 31 天，只允许 break-glass 调查，不复制进 Blua 日志或长期仓库。

### 7.4 Provider 选择

每站点配置一个 primary 和可选 fallback。fallback 只在明确“未被 provider 接受”且当前 recipient 没有 unsubscribe/complaint/bounce/provider suppression 的失败上使用；若 primary 结果未知，不立即换 provider，以免重复发送。`suppressed/complained` 永远不是 fallback 条件。

## 8. Discord

### 8.1 1.0 范围

- 支持 Discord incoming webhook 向站点管理员频道推送新评论、待审和健康告警。
- 登录用户可在通知偏好中登记自己拥有的 Discord webhook，接收回复和提及；该目标只对当前 actor 可用，不能被其他站点成员选择。
- webhook URL 视为 secret，加密保存且管理端不回显。
- 新增用户目标时执行一次验证/测试发送，允许用户随时撤销；失败达到阈值后自动暂停并提示重新配置。
- 使用 Discord 官方 payload 限制；content/embed 字段裁剪和转义，禁用任意 `@everyone`/`@here`/role mention。
- Discord webhook host/path 必须匹配官方明确 allowlist（或部署者明确批准的企业 endpoint），禁止把任意 HTTPS URL 当 Discord target；每次发送仍经 egress response cap。
- 设置 `allowed_mentions` 为空或精确 allowlist。
- 429 按 response 的 retry 信息重试；404/401/invalid webhook 永久失败并提示重新配置。

### 8.2 P2

向普通用户发送 Discord DM 需要 bot、用户 Discord identity link 和授权/隐私流程，不等同于 webhook。该能力单独设计，不以管理员 webhook 冒充用户通知。

## 9. Telegram

- 使用 Bot API `sendMessage`。
- bot token 加密保存；chat ID 是敏感配置，不进入日志。
- 管理员目标可直接配置 chat/channel ID。
- 普通用户绑定使用 deep-link 一次性 code：用户主动打开 bot，bot callback 验证 code 后关联 actor/chat，不允许手工猜测绑定。
- 成功绑定后，回复/提及遵循该用户的 Telegram 偏好；解绑会撤销 actor/chat relation，而不删除站点级管理员目标。
- 模板使用明确 parse mode 并进行对应转义；不拼接未经处理的用户名/正文。
- 按 Telegram 限流和 `retry_after` 重试；blocked bot/chat not found 视为 permanent 并禁用该目标。
- webhook/polling 接收绑定消息若在 1.0 实现，必须独立验 secret path、去重 update ID 和限制命令。

## 10. Bark

- 支持官方/自托管 Bark HTTPS endpoint。
- device key 和 endpoint 作为 secret/敏感配置；只允许 HTTPS，localhost 开发例外。
- 登录用户可在自己的通知偏好中绑定、测试和撤销 Bark 设备目标，用于回复/提及；站点管理员也可配置独立运营目标。
- 自定义 endpoint 只能经统一 egress：规范 URL、禁止 IP literal/私网/保留目标、每跳重验 redirect、固定 timeout/response size，并验证实际连接目标。
- 保存时 DNS/IP 预检不足以防 rebinding。自托管 Bark endpoint 仅在专用 egress 能验证每跳和实际连接目标时开放；否则仅允许固定官方 host/人工 allowlist，功能 fail closed。
- 标题、正文、group、icon、url 分字段编码，action URL 只来自验证过的 Blua/page URL。
- 网络/429/5xx 重试；无效 device key 永久失败。
- 日志仅记录 endpoint host hash 和 provider error code。

## 11. 站内通知

- inbox 行与外部 delivery 在 planner 同一 D1 batch 创建。
- 未读数通过按 actor 的有界查询/聚合维护；不在每个页面 bootstrap 扫描全部历史。
- `mark read` 支持 ID 列表和“读到某个 cursor”，带站点/recipient scope。
- 被删除评论的通知保留最小 tombstone 文案，链接不跳到未授权内容。
- retention 后清理已读历史，未读保留上限由站点策略控制。

## 12. Deliverability 与合规

- 每个发送域配置 SPF、DKIM、DMARC；上线前验证 alignment。
- From 使用已验证域；Reply-To 不直接使用未经验证的访客邮箱。
- 监控 hard bounce、complaint、suppression、block 和持续 4xx。
- 不向不存在/占位地址做自动测试。
- 评论通知是 transactional，不能复用该系统进行营销群发。
- 托管平台对新站点执行 domain verification、probation、volume ramp、recipient entropy/流量阶跃监控和 site/provider/deployment outbound kill switch。
- complaint、hard bounce、blocked/invalid target 立即写 purpose-scoped suppression；Queue replay、provider切换和restore都必须重新应用。
- provider suppression 若比 Blua 的 purpose scope 更宽，必须在 capability/运营文档中如实展示；必要身份邮件使用独立 suppression/account 边界，不能承诺同一 account 中一定可绕过 provider suppression。
- 邮件中明确站点来源和触发原因，提供通知偏好入口。
- 管理员可配置的模板在 1.0 只允许受限文本/token，不接受任意脚本/不安全 HTML。

## 13. 可观测性

每次 delivery 记录：

- delivery/event/correlation ID
- site ID（日志中可 hash）
- channel/provider/template version
- queue age、attempt、provider latency
- status、标准 error class、provider message ID（如非敏感）
- 不记录 recipient 明文、正文、token、webhook URL
- Email 指标分别报告 `provider_accepted` 与最终 `delivered/bounced/complained`；只有 accepted 信号的 provider 不计入 confirmed-delivery SLI。

告警：

- Queue oldest message age 超过 SLO。
- DLQ 新增或 permanent failure rate 突增。
- provider auth/domain 配置错误。
- 单站通知量异常，可能形成通知轰炸。
- unique recipient、event-to-delivery/Queue amplification、budget denial、probation volume阶跃和跨站相同内容/链接异常。
- bounce/blocked 比例超阈值。

## 14. 测试

- planner recipient/偏好/自回复/状态翻转组合表测试。
- 同一 event 和重复 Queue message 只创建一个 delivery。
- 每个 provider 的成功、429、5xx、timeout、invalid auth、unknown result contract test。
- Cloudflare Email 全部 `E_*` 分类、单 recipient、sender/destination binding 限制、daily/rate circuit 和附件关闭测试。
- Cloudflare lifecycle event 重复/乱序/未知 message/schema、deferred 不双发、bounce/complaint 不 fallback，以及专用 Queue/DLQ 无 PII 持久化测试。
- 新 sending domain preview 默认值检测并关闭；GraphQL 聚合查询不选择 recipient/subject，individual query 权限/审计/break-glass 测试。
- SMTP 465/587 在 staging 使用真实测试服务器验证 TLS 和 CRLF 防护；确认 port 25 被拒时给出可读诊断。
- Discord mention 注入、Telegram parse escaping、Bark SSRF/redirect 测试。
- Bark/custom endpoint 的 DNS rebinding、IPv4/IPv6 混淆、每跳 redirect、response bomb；无法约束实际目标时验证 feature disabled。
- HTML/text 邮件 snapshot、链接验证、无 secret/PII snapshot。
- DLQ 重放、credential 修复、provider fallback 和 lease expiry 测试。
- 重复 status/import/restore/backfill 不发历史通知；最大 mention/管理员 target/channel 下 fan-out cap 和持久 budget仍生效。
- 新站点 unverified/probation、投诉 suppression、site/provider/global kill switch和恢复后不重发演练。
- 通知负载测试不向真实用户发送，使用 sandbox/sink provider。

## 15. Outbound budget 与恶意租户控制

### 15.1 Planning budget

Planner 在创建外部 delivery 前按以下顺序执行：

1. 读取当前 comment/status/site trust，不使用 Queue 中可能过期的 recipient snapshot。
2. 生成结构化 recipient，应用 self/mute/unsubscribe/suppression并去重。
3. 应用每事件 unique recipient、每 recipient channel、总 delivery 和派生 Queue hard cap。
4. 以 event/dedupe key 对 deployment/provider/site/window 原子 `usage_reservations.reserve()`。
5. reservation 成功才插入外部 delivery；失败仍可创建站内 inbox/健康聚合，并产生一次 `budget_denied` event。
6. provider 接受后 settle actual units；permanent/suppressed release未使用额度，unknown 保留到 reconcile/expiry。

Rate Limit binding、Queue backlog metric 和 provider quota response 均不能替代该账本。跨 shard provider strict cap出现热点时使用按 provider/budget key 分片的 Durable Object。

### 15.2 Site trust enforcement

| Site state | Outbound policy |
| --- | --- |
| `unverified` | 仅 sink 或平台 allowlisted test recipient |
| `probation` | 已验证 sender/target、低 volume/recipient cap、禁自定义 egress |
| `active` | 站点额度内正常发送，持续 complaint/bounce监控 |
| `restricted` | 可只保留 inbox，暂停部分/全部外部渠道 |
| `suspended/terminated` | 不规划新外部 delivery；保留审计/申诉所需最小状态 |

状态变化对 queued delivery 立即生效，consumer发送前二次检查。恢复站点不会自动重放 suspension期间的历史评论通知；需要管理员对精确时间/类型显式批准并重新取得预算。

### 15.3 Platform response

- `outbound:all`、channel/provider/site 级 kill switch 独立，带 reason/owner/expiry/version；停发不删除 outbox或评论。
- 检测垃圾/钓鱼 campaign 时冻结 provider test/fallback、隔离 sender/domain/credential、通知上游 provider并保存最小 evidence。
- 共享 sender/provider信誉受损时可以只停受影响站点，避免全平台先失效；严重未知范围时使用 deployment kill switch。
- 对 account-level suppression、quota 或 provider incident，先按实际共享 blast radius 隔离整个 account/provider；不能只关闭触发站点后宣称其他租户不受影响。
- 事件处置和客户/provider沟通按 [16-privacy-compliance-and-incident-response.md](./16-privacy-compliance-and-incident-response.md) 执行。
