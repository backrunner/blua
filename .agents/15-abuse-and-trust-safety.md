# 防滥用与 Trust & Safety 设计

> 状态：Draft v0.1  
> 适用模式：官方多租户托管与自托管；托管模式启用全部租户信誉控制

## 1. 目标与边界

本设计不仅处理“机器垃圾评论”，还处理资源消耗、恶意租户、骚扰、威胁、doxxing、恶意链接、组织化举报和审核员滥权。系统目标是让滥用成本上升、伤害暴露时间缩短、处置可解释且可申诉，同时避免把 IP、模型分数或单次举报当成身份事实。

安全和内容治理边界如下：

- Turnstile 证明一次交互通过了 challenge，不证明内容安全、身份真实或用户善意。
- Rate Limit binding 是边缘粗粒度信号，不提供全局精确计数、计费或硬预算保证。
- LLM/第三方结果是证据，不直接成为永久封禁、法律定性或高置信身份判断。
- 管理员可以配置站点政策，但托管平台保留防止钓鱼、垃圾发送、违法使用和平台资源耗尽的部署级上限与 kill switch。
- 自动拒绝只用于高确定性、低申诉价值的输入；涉及语境、人身伤害或边界样本优先进入 pending/人工复核。
- 本文定义工程控制，不替代当地法律意见、执法判断或专业危机响应。

## 2. Abuse taxonomy

| 类别 | 示例 | 主要信号 | 默认处置方向 |
| --- | --- | --- | --- |
| 自动化垃圾 | 重复文本、SEO 链接、批量账号/guest | velocity、相似度、链接信誉、challenge | throttle/challenge/pending/spam |
| 诈骗与恶意链接 | 钓鱼、钱包诱导、恶意软件下载 | URL canonicalization、域名信誉、内容分类 | public block/pending、链接去活、站点告警 |
| 骚扰与仇恨 | 定向辱骂、跟踪、群体攻击 | report、语言模型、上下文、人审 | 临时遮蔽、限制 actor、人工复核 |
| 威胁与自伤风险 | 可信的人身威胁、自杀/自伤表达 | 高优先级 report、上下文、人工升级 | 立即限制公开传播、保全、专门 runbook |
| Doxxing/隐私暴露 | 电话、住址、证件、精确位置 | PII pattern、report、图片 EXIF/OCR（若启用） | 快速遮蔽、最小证据保全、通知 privacy owner |
| 违法/高度受限内容 | CSAM、恐怖主义材料等条件类别 | 用户举报、hash/provider、专业复核 | fail closed、隔离、禁止普通审核员下载、法律流程 |
| 审核规避 | 同形字、零宽字符、拆词、图片文字、语言切换 | 规范化差异、confusable、script/language | 风险加权、pending、规则/模型复核 |
| 举报滥用 | 组织化恶意举报、重复举报、报复 | reporter history、时间聚类、target concentration | 去重/降权，不自动处罚内容作者 |
| 资源与成本滥用 | AI、上传、搜索、导入、邮件 fan-out | usage reservation、放大系数、queue age | 拒绝昂贵阶段、降级、暂停站点 |
| 恶意租户 | 把平台用于钓鱼/垃圾通知、规避 sender 信誉 | domain verification、投诉、跨站内容相似 | probation/restrict/suspend/kill switch |
| 内部/审核员滥用 | 批量删除、敏感内容窥探、选择性恢复 | action anomaly、敏感访问、申诉推翻 | revoke session、双人复核、调查 |

## 3. Policy ownership 与优先级

从高到低应用策略：

1. **部署级不可覆盖安全上限**：资源 hard cap、禁止协议/媒体类型、私网 egress、平台 suspension、违法内容隔离、日志最小化。
2. **法律/数据区域 policy**：允许的 provider、数据传输、保留和特殊内容流程。
3. **站点 policy**：开放/平衡/严格模式、词表、链接规则、审核阈值、通知偏好。
4. **页面 policy**：锁定、作者模式、允许回复等有限覆盖。
5. **请求风险结果**：actor/site 信誉、velocity、challenge 和本次内容信号。

低层 policy 不得放宽高层 hard limit。每次决策保存 deployment/site policy version、输入版本、标准 reason codes 和适用的预算结果。policy 变更使用 canary 站点或 shadow evaluation，不直接全量替换。

建议的纯领域接口：

```ts
interface AbuseEvaluation {
  disposition: 'allow' | 'challenge' | 'throttle' | 'pending' | 'reject' | 'quarantine';
  signals: Array<{ code: string; weight: number; source: string }>;
  obligations: Array<'reserve-budget' | 'disable-links' | 'human-review' | 'notify-safety'>;
  policyVersion: number;
  expiresAt?: string;
}
```

请求 handler 不直接根据单个 score 修改评论状态；它执行 policy 返回的 disposition 和 obligations。

## 4. 输入规范化与规避检测

### 4.1 多视图原则

同时保留不同用途的表示，禁止混用：

- `source_markdown`：用户原始语义内容，经过换行/编码有效性处理，用于编辑和取证。
- `render_ast/safe_html`：展示用 AST/清洗 HTML，不反向用于审核。
- `plain_text`：从 AST 生成的文本，用于搜索、通知和基础审核。
- `risk_text`：仅用于风控的规范化视图，不向用户显示，也不能覆盖原文。
- `url_facts`：每个 URL 的 scheme、host ASCII 形式、display host、redirect policy 和信誉结果。

### 4.2 `risk_text` pipeline

1. 拒绝无效 UTF-8、孤立 surrogate（进入 JS 前由 decoder/schema 处理）和超过 code point/byte 上限的输入。
2. 记录原文 hash 后生成 NFKC 风控副本；不对展示内容做不可逆 NFKC 替换。
3. 折叠异常空白，标记并移除零宽空格、word joiner、bidi override 等风控不需要的控制字符。
4. 生成 Unicode confusable skeleton，检测 Latin/Cyrillic/Greek 等 mixed-script 标识和域名 homograph。
5. 对 URL 做标准 parser 解析、IDNA ASCII host、默认端口归一化和 percent-encoding 规范化；禁止 `javascript:`、`data:`、`file:` 等非允许协议。
6. 标记重复字符、拆词、base64/hex-like payload、文本/链接 display-target 不一致等规避信号。
7. 使用语言识别路由到支持的规则/模型；低置信或不支持语言不能默认视为安全。

规范化差异本身只是信号。合法多语言姓名、无障碍控制和代码片段需要例外测试，避免 confusable 检测成为歧视性封禁规则。

### 4.3 内容复杂度预算

- Markdown byte、code point、AST node、最大深度、表格单元、链接、mention、代码块和嵌套引用分别设硬上限。
- KaTeX 默认 `trust=false`、strict 模式、宏数量/展开深度/输入长度/渲染时间有上限；异常转义为纯文本，不无限重试。
- 链接预览默认不抓取；如后续支持，必须使用专用 egress/image proxy、缓存、response cap 和站点预算。
- 远程头像/图片默认不由浏览器直接加载。优先使用上传对象或经 Blua 代理、重编码且去追踪参数的版本；无法代理时显示文字头像/点击后导航。

## 5. Identity、reputation 与 rate controls

### 5.1 信号层次

组合以下作用域，任何单一维度都不作为最终判断：

- deployment、site、page、operation。
- Better Auth actor、guest token family、service credential。
- 受限保留期的 IP prefix HMAC；IPv4/IPv6 分别规范化，按用途使用独立 pepper。
- 粗粒度 user-agent/client version，仅作弱信号。
- site/actor age、历史 published/pending/spam/appeal 结果。
- 内容 hash/近似 hash、链接 host、asset hash、recipient graph。

不建立跨站点可逆的用户画像。托管平台为防全局攻击所需的跨站 abuse fingerprint 必须 purpose-limited、短保留、访问受限，并在隐私清单中单独说明。

### 5.2 分层控制

```text
Cloudflare WAF and bot signals
  -> POP-local Rate Limit binding for burst shedding
  -> application velocity by site actor IP-prefix and operation
  -> Turnstile escalation
  -> durable usage reservation and fan-out cap
  -> content/provider policy
```

- Rate Limit binding 的计数是 POP-local、宽松和最终一致，适合挡突发，不适合精确配额、付费计量或“只允许一次”。
- 登录、comment create、upload reservation/finalize、vote、report、OAuth exchange、provider test、import/export 分别使用独立 bucket，避免一个动作挤占所有正常读取。
- NAT 用户不能因共享 IP 被永久封禁；超过 IP soft limit 后优先 challenge，再结合 actor/site 维度。
- IPv6 不按单地址建立长期信誉；使用经过评审的 prefix 粒度和短期 HMAC，防止轻易轮换同时控制误伤。
- 返回 429 时给稳定 error code 和合理 `Retry-After`，但不泄露完整阈值、信誉分或封禁规则。

### 5.3 Actor 状态

```text
normal -> challenged -> throttled -> restricted -> banned
   ^          |             |             |
   +----------+-------------+-------------+--> reviewed restore
```

- `challenged/throttled` 通常有 expiry；`restricted` 可表示只能 pending、禁止链接或禁止通知。
- `banned` 必须有 reason、scope、actor、policy version 和申诉能力；高确定性机器人可使用简化流程。
- 账号、guest token、IP prefix 和内容指纹分别处置，禁止把共享 IP 封禁自动扩散为所有 actor 永久封禁。

## 6. 精确用量、预算与 denial-of-wallet

### 6.1 Reservation ledger

昂贵操作在调用外部系统或占用大量存储前执行 reservation：

```text
estimate upper-bound units
  -> atomically reserve deployment provider site actor operation window
  -> perform bounded operation
  -> settle actual units and release remainder
  -> timeout recovery expires orphan reservation
```

`usage_reservations` 必须有 stable idempotency key、scope、window、estimated/actual units、status 和 expiry。D1 适合低到中等并发的账本；若热点导致单行竞争或需要严格全局瞬时上限，则引入按 budget key 分片的 Durable Object。绝不使用 Cache API、Rate Limit binding 或普通 metrics 作为最终 hard-budget source of truth。

### 6.2 必须存在的预算

| 资源 | 计量单位 | 至少作用域 | 耗尽时行为 |
| --- | --- | --- | --- |
| 评论/投票/report | accepted attempt、写入 | deployment/site/actor/IP prefix | challenge、throttle 或 pending；不重试风暴 |
| AI/第三方审核 | request、input/output unit、估算成本 | deployment/provider/site/day | 跳过昂贵 provider，规则 + pending；告警 |
| Email/push | unique recipient/channel delivery | deployment/provider/site/hour/day | 停止新增外部 delivery，保留 inbox/诊断；不丢评论 |
| Queue | planned messages、retry amplification | deployment/site/event type | 合并/暂停 planner，circuit open，保留 outbox |
| R2 | reserved/uploaded/retained bytes、Class A/B op | deployment/site/actor | 上传前拒绝 reservation；不接收后再丢弃 |
| 搜索/导出/导入 | scanned rows、bytes、job CPU slice | deployment/site/job | 分页/暂停 job，保存 cursor；限制并发 |
| URL/media proxy | fetch、bytes、transform CPU | deployment/site/host | placeholder/链接降级；不从浏览器直连 |

### 6.3 Fan-out hard caps

以下是实现时必须存在的**起始硬上限类别**，具体数字在 M0/M2 用压测与 pilot 冻结：

- 每条评论的结构化 mentions、有效链接和附件数。
- 每个事件的 unique recipients、每个 recipient 的外部渠道数和总 delivery 数。
- 每个 actor/site 在滑动窗口内可创建的 notification-triggering events。
- 管理员通知目标数量、站点成员 broadcast 数和 provider test 频率。
- Queue 每个源事件最多派生的子消息数及总重试次数。
- 每个 import job 可创建的评论、附件、通知（导入默认禁止历史通知）和并行 worker 数。

现有 API 的 10 links、8 assets/comment 和 100 admin batch 可作为上界候选，但 fan-out 上限必须独立；“100 项批量审核”不能意外生成 100 x 所有成员 x 所有渠道的消息。

### 6.4 Kill switches

部署级、provider 级和 site 级分别支持：

- 禁止新评论、只允许 pending、强制 Turnstile。
- 禁止新上传/transform、只读已有安全对象。
- 停止 AI/第三方审核并切换规则 + pending。
- 停止 email/push 外发但保留 inbox/outbox。
- 暂停 Queue consumer 某 event type、停止 DLQ 自动重放。
- 暂停单站点公开内容、管理写入或全部访问。

kill switch 必须是强类型配置，有 expiry/owner/reason，变更写 control audit 和 security event。不得依赖临时改代码或删除 Queue 来止损。

## 7. Turnstile 风险门控

- 服务端 Siteverify 是必须条件；校验 `success`、expected hostname、expected action，需要时校验 `cdata`。
- token 最长 2048 字符、约 300 秒有效且单次使用；失败、过期或重复 token 要求新 challenge。
- provider 网络重试沿用同一 `idempotency_key` 且总时间有上限；业务 `Idempotency-Key` 和 Turnstile token 消费分别记录。
- challenge action 与 operation 一一对应，`comment-create` token 不能用于 report、login 或 upload。
- test/prod key、hostname 和环境隔离；不把 Turnstile 结果缓存成跨站长期信誉。
- 可访问性失败、provider outage 和隐私扩展阻止脚本时要有清晰路径：站点可转 pending/人工审核，不得静默发布，也不能永久锁死合法用户。

## 8. 自动与第三方审核

### 8.1 Pipeline

```text
schema and complexity
  -> normalized risk views
  -> identity velocity and site trust
  -> deterministic rules and URL facts
  -> optional challenge
  -> budget reservation
  -> third-party or LLM evidence
  -> versioned policy decision
  -> asynchronous review feedback
```

每个阶段输出标准 reason code 和可审计摘要。高风险 provider 不进入 comment commit 的不可控长路径；同步调用硬 timeout，超时转 pending 并由异步 job 有限重试。

### 8.2 Provider contract

- 输入使用最小字段，不发送邮箱、IP、token、精确通知目标、隐藏管理备注或无关 thread。
- 每个 provider 配置用途、地区、数据保留/训练选择、subprocessor、timeout、最大请求/响应和允许的 model version。
- 评论通过明确 JSON data 字段传入，system policy 固定；模型没有工具、URL fetch、数据库、记忆或执行能力。
- 输出必须通过 strict schema；未知 label、NaN、越界 score、额外敏感字段和超大 response 均作为 provider error。
- 模型输出不直接 hard delete、封禁或向执法机关发送数据。
- cache key 包含 site、规范化 input hash、provider/model、policy/privacy version；不跨站共享可能反推出内容的结果。
- 自定义 HTTP moderation endpoint 只允许部署者构建时/受审批配置的目标；多租户 self-service 任意 URL 在 SSRF spike 通过前不开放。

### 8.3 Evaluation

- 建立按语言、内容类别、短/长文本、混淆样本和引用语境分层的版本化标注集。
- 报告 precision、recall、false-positive rate、false-negative sample、pending rate、latency 和单位成本，不能只报告单一 accuracy。
- 阈值或模型升级先 shadow，比较人工结论和申诉推翻；达到门禁后小比例 canary。
- 人工反馈只能由授权审核员提交；保存 reviewer 与 decision version，异常 reviewer 的反馈从评估集隔离。
- 不自动用生产评论训练第三方模型；任何训练/长期保存需单独 legal basis、notice 和 opt-out/contract。

## 9. URL、媒体与恶意链接

- 评论链接默认加 `rel="nofollow ugc noopener noreferrer"`；新窗口必须隔离 opener。
- 展示 Unicode host 时同时保证实际 href 使用规范化 URL；对可疑 IDN 可显示 ASCII host 或警告，不替攻击者制作可信品牌预览。
- 禁止自动获取任意 Open Graph、favicon、Bark icon 或 avatar URL。允许时只通过专用 egress/image proxy，验证每次 redirect、限制 scheme/port/host/size/type/time，并重编码图片。
- 只在配置保存时做 DNS 预解析不能防 DNS rebinding。Cloudflare Worker 实际连接无法被应用可靠 pin 到预解析 IP 时，应使用固定 host allowlist、Cloudflare Gateway/受控外部 egress broker，或禁用该自定义 endpoint。
- 外链点击不附带 viewer/comment/token；referrer policy 至少 `strict-origin-when-cross-origin`，敏感管理页使用 `no-referrer`。
- 被判定恶意的链接可先去活并保留文本，避免整条评论立即不可申诉地删除。

## 10. 上传防滥用

### 10.1 Quarantine flow

```text
reserved -> uploaded_quarantine -> inspected -> transformed -> safe_to_attach
                                  -> rejected -> lifecycle_delete
```

- reservation 在上传前占用 bytes/object quota，绑定 site、actor、允许 media、最大 bytes、expiry 和一次性 token。
- stream 同时执行 Content-Length（存在时）和实际 byte cap；magic bytes 与完整 decoder 结果均必须匹配允许类型。
- 默认拒绝 SVG、HTML、XML、PDF、脚本、压缩包和其他主动/容器格式；不因 `image/*` 声明放行。
- 对 raster 检查 width、height、总像素、frame 数、解压比和 transform CPU；GIF/animated WebP 可选择禁用或设更低上限。
- 清除 EXIF/XMP/IPTC，特别是 GPS、设备和缩略图；公开对象优先是重编码衍生图，不直接 inline 原文件。
- 对象在 `safe_to_attach` 前不可通过公共 URL 读取；被拒内容返回通用错误，不作为文件探测 oracle。
- 独立 asset origin 返回准确 Content-Type、`X-Content-Type-Options: nosniff`、受限 CSP、内容寻址 key 和安全 disposition。

### 10.2 Malware/illegal-content provider

若接入 hash/恶意软件/违法内容第三方扫描：只传必要 hash/bytes，记录 provider 合同和地区；命中进入隔离而不是普通 spam 队列。访问隔离对象要求专门权限和审计，管理 UI 不自动渲染或下载。

## 11. 举报、申诉与内容处置

### 11.1 Report model

举报 endpoint 对匿名/登录用户开放，但受 site、actor/IP prefix、target、reason 的去重与 rate control。输入包括：

- target type/id、标准 reason category、可选有限长度说明。
- reporter actor 或短期 privacy-preserving fingerprint。
- target content version 和 report timestamp。
- safety-critical 标记只触发优先 triage，不自动认定事实。

举报不向被举报者公开 reporter 身份。审核员只看到处置所需摘要；platform safety 角色才可按政策访问更敏感信息。

### 11.2 状态机与 SLA

```text
open -> triaged -> actioned | dismissed
                   -> appealed -> upheld | reversed | modified
```

部署者必须按类别配置目标响应时间：普通 spam、骚扰/doxxing、可信威胁/高度受限内容分别升级。系统提供 queue age、unassigned、overdue 和 escalation 告警；具体法律时限由部署地区 policy 注入，不硬编码为全球统一数字。

### 11.3 处置层级

- 去活链接/附件、折叠或加敏感提示。
- 临时 public hide，同时保留最小隔离 evidence。
- 评论 pending/rejected/deleted、actor 限制/禁言、page/site 锁定。
- 对通知目标做 suppression，阻止同一内容继续外发。
- 站点 restricted/suspended/terminated。

每项处置需要 reason、scope、expiry、操作者、content version 和是否可申诉。恢复操作不能自动重新发送历史通知；被删除或 doxxing 内容恢复需额外确认。

### 11.4 Appeal

- 评论作者和受影响站点可通过短期、目标受限 token 或已登录身份申诉；guest 不要求提供更多身份证件。
- 原审核员不能单独裁定对自己动作的高风险申诉。
- 申诉 reviewer 可看到必要上下文和原 reason，不默认看到 reporter PII。
- 结果为 uphold/reverse/modify；反转会更新评论状态、actor reputation、moderation feedback 和 audit，但不删除原 decision。
- 监控按 policy/reviewer/language 的 overturn rate，用于发现误杀和审核员偏差。

## 12. 恶意租户治理

### 12.1 Site trust lifecycle

```text
unverified -> probation -> active -> restricted -> suspended -> terminated
                      ^          |             |
                      +----------+-------------+--> reviewed restore
```

- **unverified**：只能本地测试/sink provider，不允许真实外发；通过 DNS/HTML challenge 证明控制接入域名。
- **probation**：较低评论、上传、recipient、AI 和邮件日上限；禁止自定义 egress；逐步 volume ramp。
- **active**：根据历史投诉、bounce、付款/组织验证（若未来有）和安全记录提升上限。
- **restricted**：只读/全部 pending/停止外发/停止上传可分别启用，以最小化附带影响。
- **suspended**：公开与管理行为按事件策略限制，保留导出/申诉的受控路径。
- **terminated**：经 policy/法律流程清理，保留最小 suppression 与审计记录。

站点管理员不能关闭部署级恶意链接、recipient cap、provider信誉、私网 egress 和投诉 suppression 控制。

### 12.2 Outbound reputation

- 托管服务要求验证 sender/domain，站点身份在邮件和 push 中清晰可见，不允许伪装平台或其他站点。
- 新站点不能使用共享高信誉 sender 进行无限量发送；provider/account/domain 可按风险隔离。
- hard bounce、complaint、blocked bot、无效 webhook 立即进入 suppression，不因 Queue replay 继续尝试。
- Cloudflare Email 等 account-level suppression 是共享 blast radius：命中后写 `provider_account + purpose + recipient HMAC` suppression，同一逻辑通知禁止跨 provider fallback；身份/恢复邮件是独立 purpose并使用独立 account/provider，不能仅靠不同 sending domain隔离。
- 跨站相同内容、相同链接 host、大量一次性 recipient 和流量阶跃是站点风险信号。
- 提供 abuse contact、举报租户入口、证据保全和站点申诉流程。

## 13. 审核员与内部滥用

- Moderator 不能管理成员、provider secret、Origin、导出或审计保留；Analyst 不可执行内容 mutation。
- 查看 doxxing/高度受限附件需要显式“敏感内容访问”能力、reason 和审计；列表默认遮盖，不自动预览。
- 大批量删除/恢复、站点 suspension、owner/MFA reset、完整导出和审计保留变更要求 fresh MFA；高影响动作要求第二名授权人员批准。
- 批量动作先展示确切 site/filter/count，使用 async job，逐项记录结果；取消不会假装回滚已完成外部动作。
- 检测单审核员的动作速率、夜间/新设备、集中针对 actor、异常高 reject/restore 和申诉推翻率。
- 调查期间可以撤销 session、冻结权限而不删除账号/证据；调查者与被调查者权限分离。
- audit 采用 append-only writer、序列/hash chain 和独立每日摘要；这只能提供 tamper evidence，不能宣称绝对不可篡改。

## 14. 通知与 mention 防滥用

- mention 必须引用当前 site 可见 actor ID，不能把任意邮箱、Discord role、Telegram chat 或 Bark device 当 recipient。
- 每事件先去重 recipient，再应用 self-reply、mute、unsubscribe、status 和 suppression，最后执行 fan-out cap 与预算 reservation。
- pending/spam/rejected 内容不向普通 recipient 外发；状态首次进入 published 时才可规划一次通知。
- 模板按 Email HTML/text、Discord、Telegram、Bark 分别转义；Discord `allowed_mentions` 默认空，禁止 `@everyone/@here/role`。
- 通知 excerpt 限长，恶意链接可去活；provider test 只向已验证目标发送且有严格频率上限。
- 导入、backfill、restore、rerender 和审核规则重跑默认设置 `suppressNotifications=true`。
- 单个 provider degraded 时 circuit open，不能用 fallback 重复发送结果未知的 delivery。

## 15. Detection、处置与反馈闭环

### 15.1 安全事件

标准事件至少包括：

- `abuse.rate-throttled`、`challenge.failed`、`budget.reservation-denied`。
- `comment.high-risk`、`report.safety-critical`、`appeal.reversed`。
- `site.probation-changed`、`site.outbound-suspended`、`provider.circuit-open`。
- `moderator.bulk-action`、`moderator.sensitive-content-viewed`、`policy.changed`。
- `egress.denied`、`asset.quarantined`、`notification.fanout-capped`。

事件只保存必要 ID、标准 reason、policy version、计数和时间；不把正文、完整 IP、recipient、token 或 secret 放入日志。需要内容的调查通过受权数据库查询，不复制到 observability 平台。

### 15.2 指标

- accepted/pending/spam/reject/challenge/throttle rate，按部署和低基数策略版本聚合。
- duplicate/near-duplicate、link risk、normalization delta、unsupported language。
- report-to-comment、unique reporter、brigading score、time-to-triage/time-to-safety。
- appeal rate、overturn rate、reviewer disagreement、policy/model drift。
- AI/邮件/R2/Queue 单条 accepted comment 的放大系数和 p95/p99 fan-out。
- site probation/suspension、complaint/bounce、provider reputation 和 kill switch 使用。

站点/actor 等高基数维度进入访问受控的 Analytics Engine/采样 security events，不作为普通 metrics label。

### 15.3 Safe response loop

1. 自动控制只做可逆的 challenge/throttle/pending/quarantine。
2. 高优先级 queue 由有权限 reviewer 处理，记录 reason 和证据最小摘要。
3. 处置同步到 public visibility、notification suppression、actor/site trust 和 usage control。
4. 申诉结果反向更新 policy evaluation dataset，但不自动训练或修改阈值。
5. 每周检查误杀、漏判、语言偏差、成本和审核员异常；policy 变更走版本/canary/rollback。

## 16. 验收要求

- 同一垃圾活动跨多个 IP/POP/site/guest token 时，应用预算仍能限制 AI、通知和 R2 总成本。
- Unicode confusable、零宽、bidi、混合语言和 URL 编码 corpus 不会绕过确定性 URL/长度规则，也不会错误修改公开原文。
- 10 倍重复 Queue、状态翻转、导入和 restore 不产生历史通知风暴。
- report brigading 不自动删除内容；doxxing/可信威胁可在目标 SLA 内遮蔽并保全最小证据。
- reviewer 无法查看不属于其 site/scope 的 report、appeal 或敏感附件；高风险批量动作和导出需要 fresh MFA/双人控制。
- 新托管租户未完成 domain verification/probation 前不能调用真实 outbound provider 或任意自定义 egress。
- AI/provider 预算耗尽、超时和 schema 失败都转为明确 pending/降级，不静默放行或无限重试。
- 每项自动/人工处置可由 decision、policy version、security event 和 audit 串联，且不在日志复制敏感正文。

具体测试用例、release gate 和 evidence 格式见 [17-security-verification-plan.md](./17-security-verification-plan.md)。隐私保留与事件响应见 [16-privacy-compliance-and-incident-response.md](./16-privacy-compliance-and-incident-response.md)。
