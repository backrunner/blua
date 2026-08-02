# 身份、安全、Turnstile 与反垃圾设计

## 1. 安全目标

Blua 接收并跨站展示不可信内容，且一个部署承载多个站点。核心安全目标是：

- 防止一个站点读取或修改另一个站点的数据。
- 防止评论内容在宿主页面、管理端和通知渠道执行代码。
- 防止第三方 Cookie 限制造成身份错乱或静默降级。
- 降低自动化垃圾、撞库、滥用上传、通知轰炸和 AI 成本攻击。
- 秘密、邮箱、IP 和审核输入遵循最小暴露与可删除原则。
- 管理员操作可追踪，高风险操作可撤销或需要二次确认。

## 2. Better Auth 设计

### 2.1 基线配置

实现时以当前 Better Auth 类型为准，目标配置语义如下：

```ts
betterAuth({
  baseURL: canonicalAuthBaseUrl,
  database: drizzleAdapter(controlDb, {
    provider: 'sqlite',
    schema: controlSchema,
  }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    revokeSessionsOnPasswordReset: true,
  },
  trustedOrigins: configuredAdminAndAuthOrigins,
  advanced: {
    useSecureCookies: true,
  },
  rateLimit: {
    enabled: true,
    storage: 'database',
  },
  session: {
    freshAge: 5 * 60,
    cookieCache: { enabled: false },
  },
});
```

硬要求：

- 不注册、代理或链接公开 password sign-up UI。
- 即使 UI 隐藏，也验证 `/sign-up/email` 确实被 `disableSignUp` 拒绝。
- 使用 `cf-connecting-ip` 作为受信 IP header；不信任客户端提供的 X-Forwarded-For 链。
- production 使用配置中的静态 canonical `baseURL`；不从 Host/Forwarded 动态推导 auth origin，不启用 Better Auth `trustedProxyHeaders`。
- production 强制 Secure cookie；admin/auth 尽量同一 site 保持 SameSite=Lax。
- Better Auth 的 Origin/CSRF 检查不得关闭。`trustedOrigins` 只接受部署配置生成的精确 admin/auth origin，不接受请求回显或裸 wildcard。
- privileged 敏感操作 freshness 目标不超过 5 分钟。Better Auth 默认 freshness 不能直接沿用为生产安全决策。
- cookie cache 会延迟 server session/revocation 变化；管理员敏感 endpoint 禁用/绕过 cookie cache并查询当前 session、MFA、membership。上面配置展示目标语义，编码时以当前版本类型验证。
- auth schema 使用 Better Auth CLI 生成后纳入 Drizzle migration。
- auth dependency 升级运行 schema diff、cookie/session 和 endpoint contract test。

### 2.2 管理员生命周期

**首次 bootstrap**

1. 部署者设置一次性 `BLUA_BOOTSTRAP_TOKEN` Worker secret。
2. `/internal/bootstrap-owner` 仅在 `bootstrap_state=uninitialized` 时接受请求。
3. 比较 token 使用恒定时间方法；请求还受 Cloudflare Access 或明确来源限制。
4. 通过 Better Auth 支持的 server/admin API 创建 owner 及 password account。
5. 同一 D1 batch/可验证序列把状态改为 initialized 并记录审计。
6. 部署者删除/轮换 bootstrap secret；之后 endpoint 固定返回 404/410。

Better Auth 的具体 first-user server API 是 M0 必做 spike；不得绕过其密码 hash 实现直接写 account 表。

**后续账号**

- owner/admin 创建 invite 或直接创建预配置账号。
- invite token 单次、短期、hash 后入库；接受 invite 可设置密码，但不构成公开注册。
- 最后一个 owner 不可删除。
- 角色变化、账号封禁、session revoke 写审计。
- 修改密码、provider secret、origin、owner 权限要求 fresh session。

### 2.3 评论者社交身份

- 社交 provider 由部署级 allowlist 开启；site 只能选择已配置 provider。
- OAuth 首次登录可以创建 Better Auth user/account，这是社交身份建立，不开放密码注册。
- public profile 投影到 data shard 的 `site_actors`，评论只引用 actor。
- provider access/refresh token 若不用于 Blua 后续能力，应配置为不长期保留或加密保存。
- 账号合并需要重新验证双方身份，防止仅凭相同邮箱自动接管。

### 2.4 管理员 TOTP、恢复与 break-glass

- 所有拥有任一 active `owner/admin/moderator/analyst` membership 的用户强制 TOTP；密码验证后未完成 enrollment/second factor 的 session 只能访问 MFA setup/recovery。
- TOTP secret 必须使用 deployment/user/purpose 绑定 AAD 的 envelope 加密。验证窗口、时钟偏差和尝试次数有界，并对重复失败执行独立 rate/budget。
- Better Auth 2FA 的 backup code 存储必须显式配置/改造为逐码强 hash 或 envelope 密文；不能接受当前依赖版本可能可直接使用的默认明文值。每个 code 单次原子消费，生成/下载只显示一次。
- MFA reset 需要 fresh password、已有 TOTP/backup code，或受控恢复流程；owner/platform owner 的人工恢复要求第二审批、短期 session 和完整 audit/security event。
- 至少维护两个 owner。最后 owner 约束不能代替 break-glass；break-glass credential 离线保管、双人启用、短期、限定 source，并在使用后撤销和复盘。
- 1.0 不启用管理员 passkey 直接登录，因为 Better Auth 当前插件组合下需要先证明 passkey 路径也执行相同 privileged TOTP/step-up、恢复和撤销；作为 P2 spike处理。
- 密码重置、MFA reset、角色撤销、账号 disable 后立即撤销相关 session/token family，并验证敏感 endpoint 不接受旧 cookie cache。

## 3. 跨站嵌入登录

任意站点上的 embed 不使用 Better Auth Cookie 直接鉴权，因为 Safari ITP 和浏览器第三方 Cookie 策略会导致不可预测失败。

### 3.1 Popup + PKCE 协议

1. SDK 生成 cryptographic `state`、PKCE verifier/challenge 和 nonce，保存在当前 tab 内存/sessionStorage。
2. SDK 请求 auth start URL，参数含 `siteKey`、精确 origin、challenge、state。
3. API 验证 origin 在 site allowlist，签发短期 auth transaction。
4. popup 在 Blua first-party origin 完成 Better Auth social flow。
5. complete endpoint 创建 60 秒有效、单次的 exchange code，绑定 user/site/origin/challenge/nonce。
6. popup 使用 `window.opener.postMessage(payload, exactOrigin)`；校验 opener 存在后关闭。
7. SDK 校验 event origin、source window 和 state，再发送 code + verifier 到 exchange。
8. API 原子消费 code，签发 15 分钟 access token 和可轮换 embed session credential。

RFC 9700 约束：

- OAuth redirect URI 与 provider 注册值 exact match，不使用 prefix、动态 wildcard 或通用 redirector。
- transaction 绑定 provider issuer；callback 验证 expected issuer，防 authorization server mix-up。若 provider 支持 `iss` response，必须匹配。
- PKCE 只使用 `S256`，每次 transaction 独立 verifier；state/nonce/code 在短期持久 store 单次消费。
- OAuth error/callback 页面同样只向原 opener exact origin回传，不把 provider error、code 或 token 写入 URL analytics/referrer。
- Refresh token rotation、sender constraints 等按 provider 当前能力启用；OAuth provider token若无后续用途不长期保存。

### 3.2 Token 约束

- access token `aud=blua-embed`，含 site ID、origin hash、actor ID、scopes、jti、iat/exp。
- 不含邮箱、OAuth token、管理角色或 shard ID。
- token 只通过 Authorization header，不进入 URL、日志和 analytics。
- session credential 保存于宿主 origin 的 sessionStorage/IndexedDB，并受 XSS 风险说明；默认不跨浏览器永久登录。
- refresh rotation 检测旧 token 重用，发现后撤销 token family。
- 登出撤销 family，并清理 SDK 本地 credential。
- Access token verifier 使用配置的算法 allowlist 和受控 key set，严格验证 `alg/kid/iss/aud/sub/site/origin/scopes/jti/iat/nbf/exp`；拒绝 `none`、算法混淆、未知/重复 kid 和 header 指定任意 JWKS URL。
- signing key 使用 current/previous version 和明确 overlap；旧 key 到期后 fail closed。Refresh family reuse 产生高优先级 security event并撤销整个 family。

## 4. 访客身份

- SDK 在宿主 origin 保存一个站点作用域 opaque guest token。
- API 只保存 HMAC hash，token 绑定 site 和 origin。
- 访客邮箱加密保存，只用于通知/管理，公开 DTO 不返回。
- 同邮箱不自动视为同一人；避免知道邮箱即可编辑历史评论。
- 编辑/删除同时检查 token actor、comment actor、edit window 和状态。
- token 丢失后默认无法接管旧评论；管理员可按流程协助，不提供邮箱猜测恢复接口。

## 5. 权限模型

| 动作 | Owner | Admin | Moderator | Analyst |
| --- | --- | --- | --- | --- |
| 查看评论/统计 | 是 | 是 | 是 | 是 |
| 审核/编辑/删除评论 | 是 | 是 | 是 | 否 |
| 页面锁定/合并 | 是 | 是 | 可配置 | 否 |
| 修改普通站点配置 | 是 | 是 | 否 | 否 |
| 管理成员/角色 | 是 | 可管理非 owner | 否 | 否 |
| 修改 provider secret/origin/key | 是 | 可配置 | 否 | 否 |
| 删除/迁移站点 | 是 | 否 | 否 | 否 |
| 查看审计 | 是 | 是 | 只读相关 | 只读 |

每个 use case 调用显式 policy 函数；不能依赖路由名称或前端可见性推断权限。

## 6. 威胁与控制

| 威胁 | 主要控制 |
| --- | --- |
| 跨站点 IDOR | repository 必须接收 SiteScope；复合条件/索引；跨租户负向测试 |
| Public cache 身份泄漏 | public bootstrap 与 viewer overlay 分离；credential/consistency read no-store；先 Origin 后内部 body cache |
| Stored XSS | Markdown AST pipeline、HTML allowlist、URL protocol allowlist、CSP、无 raw client HTML |
| 管理端 CSRF | SameSite Cookie、Better Auth origin/CSRF、同源 mutation、fresh session |
| CORS 绕过 | 精确 origin parser/matcher；CORS 不作为数据权限；bearer/guest token |
| OAuth login CSRF | state、nonce、PKCE、一次性 transaction、精确 redirect/origin |
| Popup token 泄漏 | exact postMessage target/source、短 code、单次交换、无 URL bearer |
| 密码撞库/枚举 | Better Auth rate limit、统一错误、Turnstile risk gate、session revoke |
| SSRF | provider 固定 endpoint；自定义 URL 仅 HTTPS、解析后阻止私网/保留地址、限制 redirect |
| 上传恶意文件 | 大小/magic bytes/像素限制、独立 asset domain、nosniff、CSP、不可执行 disposition |
| SQL 注入 | Drizzle/绑定参数；动态 sort 从静态 enum 映射 |
| 通知注入 | HTML/text/Markdown 分渠道转义、长度限制、mention 禁用或 allowlist |
| Queue 重放 | event/delivery unique key、幂等 consumer、显式 ack/retry |
| Secret 泄漏 | Worker secret + envelope encryption、字段 redaction、永不回显 |
| Prompt injection | 评论仅作为引用数据；固定 system policy；结构化输出；不允许模型调用工具 |
| AI 成本攻击 | risk gating、采样、site budget、token/input cap、cache hash、circuit breaker |
| 审核误杀 | pending 而非永久删除、reason/trace、人工 override、离线评估 |
| 日志泄露 | 不记录正文/完整邮箱/token/IP；hash 站点/actor；采样前 redaction |
| 恶意租户发信/钓鱼 | domain verification、probation、recipient/volume cap、complaint suppression、site/provider kill switch |
| 举报/审核员滥用 | report 去重不自动处罚、申诉独立复核、敏感查看审计、高风险批量双人控制 |
| 供应链 compromise | frozen lockfile、SBOM/provenance、短期发布身份、SDK immutable URL/SRI |

## 7. Secret 管理

### 7.1 分类

- 部署级 secret：Better Auth secret、token signing key、envelope master keys、OAuth client secrets、全局 provider keys。使用 Worker Secrets/Secrets Store。
- 站点级 secret：Turnstile secret、Resend/SMTP/Telegram/Discord/Bark 配置。使用 AES-GCM envelope 加密后存 control D1。
- 用户级 push secret：用户主动绑定的 Discord webhook、Telegram relation、Bark device 配置。使用相同 envelope 方案存对应 data shard，并严格限制 actor scope。
- 公开配置：Turnstile site key、provider enabled state、theme，不加密但需审计。

### 7.2 Envelope 格式

```text
keyVersion | algorithm | nonce | ciphertext | authTag
AAD = deploymentId + siteId + providerConfigId + fieldName
```

- master key 不入库。
- 支持 current/previous key version，后台 resumable rotation 重加密。
- 解密只在 provider 调用作用域；不缓存到全局可变对象，不输出日志。
- 管理 API 只能替换 secret，不能读取明文。

## 8. Turnstile

### 8.1 使用策略

Turnstile 是 adaptive challenge：

- 新 guest、低信誉、快速提交、链接多、重复内容、rate-limit 临界值时要求。
- 站点可配置 always，但默认不对每次低风险已登录操作打断。
- password login 在异常/失败阈值后触发；管理敏感操作不以 Turnstile 替代 fresh auth。

### 8.2 服务端验证

```text
browser obtains token
  -> Blua API
  -> POST https://challenges.cloudflare.com/turnstile/v0/siteverify
  -> verify success + expected hostname + expected action
  -> consume result in current operation only
```

要求：

- secret 只在服务端。
- token 最长 2048 字符，约 5 分钟有效且单次使用；重复/超时要求客户端重新挑战。
- 传 `remoteip` 时只使用受信 `CF-Connecting-IP`。
- 对临时网络/5xx 使用相同 idempotency key 做有限重试；请求总预算有 hard timeout。
- 检查返回 `hostname`、`action`，需要时校验 `cdata`。
- Siteverify 不可用时按 policy `fail-closed` 到 pending/challenge error；不默认无条件发布。
- 使用 Cloudflare 官方 test keys 做测试，生产 secret 不用于自动测试。

### 8.3 多站点 widget

- 每个站点优先拥有独立 widget/site key，hostname allowlist 与 `site_origins` 同步。
- widget 创建/更新是受审计的管理任务，不在普通请求动态调用 Cloudflare REST API。
- 站点也可提供自有 Turnstile 配置；secret 加密入库。
- 来源变更时先更新 widget，再启用应用来源；删除时反向执行，避免中断。

## 9. 分层限流

```text
Cloudflare WAF / platform limits
  -> Worker Rate Limiting binding (coarse, POP-local and permissive)
  -> Better Auth endpoint rate limits
  -> application policy (site + actor + IP prefix + operation)
  -> Turnstile escalation
  -> moderation/provider budget
```

限流维度不能只依赖 IP，NAT 会误伤，IPv6 地址又容易轮换。组合使用：

- site ID
- authenticated actor/guest token
- IP prefix 的短期 HMAC
- user agent coarse hash（弱信号）
- action 和 page ID

返回标准 429、`Retry-After` 和稳定 code。Rate Limit binding 是 POP-local、宽松且最终一致，只适合 burst shedding；不能用于一次性 token、hard budget、计费或跨 POP 精确控制。site/actor 的持久 usage reservation 在 data shard 完成；跨 shard deployment/provider strict cap 如有热点采用按 budget key 分片的 Durable Object。MVP 不用 D1 单行热计数器承担所有流量。

## 10. 反垃圾 pipeline

### 10.1 信号阶段

1. **Input**：byte/code point/AST 复杂度、Unicode 控制字符、空白、非法 URL、附件类型。
2. **Identity**：账号/guest 年龄、历史状态、被封禁、origin。
3. **Velocity**：提交频率、页面/站点突发、重复请求。
4. **Content rules**：规范化文本、重复/近似重复、链接域、关键词、honeypot、time-to-submit。
5. **Challenge**：根据前述风险决定是否要求 Turnstile。
6. **Providers**：传统第三方/LLM 的同步或异步证据。
7. **Policy**：组合 score/reasons 产生 publish/pending/reject/spam。

每一步输出标准 signal，不直接散落修改 comment status。

### 10.2 执行模式

| 模式 | 行为 | 场景 |
| --- | --- | --- |
| `strict` | 先 pending，异步 provider 通过后发布 | 高风险/受监管站点 |
| `balanced`（默认） | 低风险同步发布，中风险 pending + 深审，高风险拒绝 | 普通站点 |
| `open` | 规则通过先发布，异步后审可撤回 | 低风险社区，需接受短时暴露 |

确定性恶意输入可以在入库前拒绝；需要审计/模型判断的内容优先保存 pending，而不是丢失。

### 10.3 Provider 接口

```ts
interface ProviderEvidence {
  provider: string;
  modelVersion?: string;
  score: number;
  labels: string[];
  reasons: string[];
  usage?: { inputUnits?: number; outputUnits?: number; costMicros?: number };
  rawReference?: string;
}
```

provider adapter 负责：

- 请求/响应 schema、timeout、AbortSignal。
- provider-specific score 到 0..1 的校准。
- 429/5xx/network/permanent error 分类。
- PII redaction 和数据出境 policy。
- 记录最小 trace，不保存完整供应商响应正文。

policy engine 负责最终 action，不允许 adapter 直接 hard delete。

### 10.4 第三方与 LLM provider

首批候选：

- Akismet：传统垃圾评论信号。
- 自定义 HTTPS moderation endpoint：部署方业务规则。
- Cloudflare Workers AI：Cloudflare 内推理选项。
- OpenAI-compatible endpoint：统一结构化分类接口。

LLM 要求：

- system instruction 固定且版本化，评论放入明确 data 字段。
- 模型无工具、网络、数据库访问能力。
- 输入只包含审核必需文本和粗粒度上下文，不包含邮箱、IP、token、secret。
- 输出强制 JSON/schema：labels、score、reason codes；解析失败视为 provider error。
- 限制 input/output tokens、单次 timeout、并发和每日 site budget。
- 使用文本 hash + policy/model version 缓存重复判断，不跨站点共享可能泄露的结果。
- 模型更换必须用标注集做离线 precision/recall 和成本评估。
- 默认阈值附近进入 pending，单模型结果不自动永久封禁 actor。
- provider privacy profile 记录发送字段、地区、保留/训练选择、subprocessor 和删除能力；未批准地区不可静默 fallback。
- 调用前 reserve input/output/cost upper bound，响应后 settle；reservation拒绝时使用规则 + pending，不先调用后记账。

### 10.6 Unicode、链接与多语言规避

- 保留展示原文；另生成 NFKC、去/标记零宽和 bidi control、confusable skeleton、mixed-script 和折叠空白的 `risk_text`。
- URL 通过标准 parser、IDNA ASCII host、默认端口和 percent-encoding 规范化；检测 display host 与实际 target 不一致。`javascript/data/file` 等不允许协议在 renderer前拒绝。
- 不支持/低置信语言不能自动视为安全；模型/规则按语言路由，版本化标注集覆盖合法多语言姓名、引用、代码和 confusable false positive。
- 规则使用原文 hash + risk view/version，不能用不可逆规范化结果覆盖用户内容或 revision。
- link preview、远程头像/图片默认不抓取/直连；启用时经统一 egress/image proxy，并计入预算。

### 10.7 Report、appeal 与人工处置

- Report 接受标准 category 和有限说明，对 reporter/target/category/window 去重和限流；举报数量本身不自动改变评论/actor状态。
- doxxing、可信威胁和高度受限内容可先 public hide/quarantine、停止通知传播，再由受权人员复核；restricted evidence 不进入普通日志/管理列表自动预览。
- Enforcement 保存 action、scope、reason、expiry、reviewer、policy/content version。永久 actor/site 处置和敏感批量动作要求 fresh MFA，必要时第二审批。
- 作者/站点可申诉；原高风险 reviewer 不能单独裁定，reverse/modify 保留原 decision并更新 feedback。
- 监控 report brigading、time-to-safety、appeal overturn、reviewer disagreement/异常动作，而不是只追求 spam 命中率。

### 10.5 初始 policy 示例

以下只是可测试起点，不是固定产品事实：

```text
hard invalid / banned actor / malware asset -> reject
deterministic spam score >= 0.95          -> spam
combined score >= 0.80                    -> pending
combined score <= 0.25 + challenge pass   -> publish
otherwise                                  -> pending or async review
```

阈值按站点模式和反馈数据版本化。每次 decision 保存 policy version 和 input hash。

## 11. 故障和降级

| 故障 | 默认行为 |
| --- | --- |
| Turnstile 4xx invalid token | 要求重新挑战，不创建评论 |
| Turnstile timeout/5xx | 有限重试；balanced/strict 转 pending 或返回可重试 challenge error |
| 同步 moderation 超时 | 保存 pending，排队异步重试 |
| AI budget 耗尽 | 跳过 AI，使用规则 + pending policy，发健康告警 |
| Queue 不可用 | 评论事务保留 outbox，scheduled drain 重试 |
| provider 长期故障 | circuit open，停止放大请求，显示集成 degraded |
| FTS 不可用/索引延迟 | 管理搜索降级，评论读写继续 |
| 精确 AI/通知/R2 预算耗尽 | 拒绝新的昂贵 reservation；AI 规则 + pending、通知保留 inbox/outbox、上传在接收 bytes 前拒绝 |
| Egress target 无法防 DNS rebinding | 自定义 endpoint/remote media 功能保持关闭，只允许固定 provider host |
| Audit/security event writer 对高风险管理动作失败 | owner/key/export/suspension 等 mutation fail closed；普通探测可降级到有界计数并告警 |

## 12. 安全与审核测试

- 跨 site 的每个 resource ID 做 IDOR test。
- Markdown/URL/属性上下文使用 OWASP XSS payload corpus 和自定义回归样本。
- OAuth state/PKCE/code replay、错误 opener/source/origin、token family reuse。
- OAuth exact redirect/issuer mix-up；JWT `none`/算法混淆、aud/iss/kid/key rotation/clock/replay negative corpus。
- password sign-up endpoint 在生产配置下始终拒绝。
- privileged TOTP enrollment、backup code at-rest/单次、5 分钟 freshness、cookie cache revoke、MFA reset和 break-glass。
- Turnstile missing/invalid/expired/duplicate/action mismatch/hostname mismatch/timeout。
- 限流在 IPv4/IPv6/NAT/多个 site 维度测试，不信任伪造 forwarded header。
- moderation provider schema 错误、429、5xx、超时、恶意 prompt、超长输入、预算耗尽。
- Unicode confusable/零宽/bidi/混合 script/多语言误伤、恶意 IDN/percent-encoded URL。
- report brigading、申诉 reviewer conflict、敏感 evidence访问和审核员批量异常。
- envelope key rotation、错误 AAD、旧 key 读取和日志 redaction。
- Queue/event 重放不会重复通知或重复状态翻转。
- 每个 release candidate 做依赖扫描、secret scan、SAST 和人工 threat review。

## 13. Upload 与 egress 安全执行

### 13.1 Upload quarantine

- 对象状态为 `uploaded_quarantine` 前不可公开；验证 byte、magic、完整 decoder、像素、frame、解压比和 transform CPU。
- 默认只允许明确 raster 子集，拒绝 SVG/HTML/XML/PDF/压缩包/主动格式；公开图是清除 EXIF/XMP/IPTC/GPS 后的安全衍生对象。
- 只读 header 不能证明文件可安全解码；若 Worker 内无法有界解码/重编码，降低格式/大小上限或使用隔离且有配额的图像服务。
- asset origin 使用内容寻址、准确 Content-Type、`nosniff`、受限 CSP/disposition；quarantine/original/export 不通过公共 route。

### 13.2 Unified egress

- Provider adapter 只能访问构建时固定 endpoint或 typed `EgressBroker`；禁止 `fetch(config.url)` 散落在业务代码。
- URL 禁 userinfo、非 HTTPS、IP literal、非允许 port、localhost/private/link-local/reserved 地址；每次 redirect重验，限制 hops/time/response bytes/type。
- 仅在保存配置时预解析 DNS不能防 rebinding。如果无法验证/pin实际连接目标，多租户自定义 moderation/webhook/Bark endpoint和remote media默认关闭，或经 Cloudflare Gateway/受控外部代理。
- egress log只含批准 provider/host hash、status/error/bytes/latency，不含 URL query、recipient、secret或response body。

## 14. 平台与审核员滥用控制

- 托管 site 使用 `unverified -> probation -> active -> restricted -> suspended -> terminated`；domain verification、volume ramp、投诉/bounce和跨站相似活动影响状态。
- 新/受限站点不可使用真实 outbound、自定义 egress或高预算 provider；site admin不能关闭 deployment hard cap、私网拒绝、主动文件和 platform suspension。
- Moderator/Analyst按 [05-domain-and-data.md](./05-domain-and-data.md) 的 report/appeal/enforcement scope工作；敏感查看有独立 capability/reason/audit。
- 角色、MFA、Origin、provider secret、导出、站点 suspension和大范围处置产生 typed security event；异常 reviewer速率/集中目标/申诉推翻触发调查。
- 详细 abuse lifecycle 与事件响应分别见 [15-abuse-and-trust-safety.md](./15-abuse-and-trust-safety.md) 和 [16-privacy-compliance-and-incident-response.md](./16-privacy-compliance-and-incident-response.md)。
