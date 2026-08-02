# Blua 安全威胁模型

> 状态：Draft v0.1  
> 评审基线：2026-08-01  
> 目标基线：OWASP ASVS 5.0 Level 2；身份、租户隔离、密钥与恢复控制向 Level 3 靠拢

## Executive summary

Blua 是面向公网的多租户评论与通知平台，最高风险集中在跨租户授权和缓存分区、管理员身份接管、跨站 OAuth/token bridge、存储型 XSS、可出网 provider 的 SSRF，以及由评论、上传、AI 审核和通知 fan-out 造成的 denial-of-wallet。恶意租户还可能把托管服务用作垃圾邮件或钓鱼基础设施。当前仓库只有设计文档，没有实现代码、部署配置或测试证据；因此下表中的“现有控制”均表示**已写入设计的计划控制**，不能视为已经实现或验证。MVP 发布必须以 [17-security-verification-plan.md](./17-security-verification-plan.md) 的门禁证据替代设计声明。

## Scope and assumptions

**范围**

- 运行时：计划中的 `blua-api`、`blua-jobs`、`blua-assets`、SvelteKit 管理端、SDK/SSR helpers、D1、R2、Queues、Cache API 与外部 provider。
- 身份：Better Auth 管理会话、评论者 OAuth popup、guest capability、service credential、TOTP MFA 与恢复流程。
- 内容：评论 Markdown/HTML、KaTeX、链接、头像、图片上传、导入导出、搜索、通知模板和 AI/第三方审核输入。
- 运营：多租户托管、自托管、日志、审计、备份恢复、CI、npm 发布和供应链。
- 当前 evidence paths 是 `.agents/*.md`；`apps/`、`packages/`、`migrations/` 等仅为 [04-module-design.md](./04-module-design.md) 中的计划路径，代码创建后必须重新做 repository-grounded threat review。

**明确假设**

- 同时考虑官方公网多租户托管与自托管；托管模式中租户管理员本身可能恶意。
- 评论默认公开，但 viewer 身份、作者可见 pending、管理数据、通知目标、provider trace、导出和安全事件均为私有数据。
- Internet 用户可匿名读、创建 guest session、提交评论、上传候选图片并触发受限的外部处理。
- Cloudflare 账号、Worker runtime 和平台隔离视为可信计算基础，但错误 binding、route、cache 或 IAM 配置仍在范围内。
- 初始规模采用现有规划中的 100 个站点/100 万评论压测模型；风险排序仍按可扩展公共服务而非小型个人实例计算。
- 目前没有证据表明系统面向未成年人、医疗、金融或其他特殊类别数据；若属实，隐私、人工审核和事件响应要求需上调。

**范围外**

- Cloudflare 自身基础设施漏洞、浏览器引擎 0-day、OAuth/邮件供应商内部失陷。
- 租户上传任意服务端代码、原生客户端、支付与计费，因为这些能力不在 1.0 范围。
- 对内容是否合法作自动法律判断；系统只提供分类、保全、限制和升级机制。

**会改变风险排序的开放问题**

- 是否确定运营官方托管服务；若只提供自托管，恶意租户、平台级发信信誉和跨客户事件通知风险会下降。
- 是否接收未成年人或医疗、财务、政治等高敏感社区；若是，TM-011、TM-015 的优先级上调为 critical，并需要专门法律/Trust & Safety 评审。
- 首批生产资源的数据驻留地区、控制者/处理者角色和可用的 Cloudflare account 安全能力尚未冻结。

## System model

### Primary components

| 组件 | 安全职责 | Evidence anchor |
| --- | --- | --- |
| Embed SDK 与框架适配 | 公开读取、guest/embed token、本地草稿、跨站 popup、受控 HTML 注入 | [07-sdk-and-admin.md](./07-sdk-and-admin.md) |
| `blua-api` Worker | Origin/CORS、认证、授权、schema、风险门控、D1 写入和 outbox | [03-system-architecture.md](./03-system-architecture.md), [06-api-and-events.md](./06-api-and-events.md) |
| SvelteKit Admin | 同源会话、RBAC 工作流、审核、配置、导入导出和审计查询 | [07-sdk-and-admin.md](./07-sdk-and-admin.md) |
| `blua-assets` Worker | 上传 reservation、quarantine、验证、R2 对象读取与安全响应头 | [04-module-design.md](./04-module-design.md), [10-cloudflare-operations.md](./10-cloudflare-operations.md) |
| Control D1 | Better Auth、成员关系、站点路由、provider 配置和控制面审计 | [05-domain-and-data.md](./05-domain-and-data.md) |
| Data D1 shards | 页面、评论、审核、通知、outbox、用量和站点审计 | [05-domain-and-data.md](./05-domain-and-data.md) |
| R2 | 附件、quarantine、导入导出、备份和审计摘要 | [05-domain-and-data.md](./05-domain-and-data.md) |
| Queues 与 `blua-jobs` | 至少一次事件、异步审核、通知、清理、保留和修复任务 | [09-notifications.md](./09-notifications.md), [10-cloudflare-operations.md](./10-cloudflare-operations.md) |
| Egress/providers | Turnstile、OAuth、AI/审核、邮件、Discord、Telegram、Bark | [08-auth-security-moderation.md](./08-auth-security-moderation.md), [09-notifications.md](./09-notifications.md) |
| CI/npm 发布 | 依赖、迁移、Worker/SDK 构建、provenance 与部署产物 | [12-project-plan.md](./12-project-plan.md) |

### Data flows and trust boundaries

- **Internet/宿主页面 -> SDK -> API**：跨 HTTPS 传 page key、Origin、公开查询、评论、guest/bearer token 和 Turnstile token。计划保证是精确 Origin 匹配、运行时 schema、body cap、租户解析和分层限流；CORS 不是授权。
- **公共读取 -> Worker 内部公共 body cache**：只允许无 Cookie、无 Authorization、无 guest token、无 consistency token 的 published 投影。Worker 必须先校验 Origin，再查询 cache；缓存对象不保存 ACAO 等请求相关 header，响应时重新生成。
- **SDK -> first-party auth popup -> OAuth provider -> API**：传 state、nonce、PKCE、OAuth code 和一次性交换码。计划保证 exact redirect URI/issuer、精确 `postMessage` 双向 origin、code 原子消费和短期 site/origin-scoped token。
- **Admin browser -> SvelteKit -> Service Binding -> API**：传 HttpOnly session、管理命令和 PII。计划保证同源 Cookie、Better Auth CSRF/Origin 检查、强制 TOTP、fresh session、每个 use case 的 RBAC/BFLA 校验。
- **API -> Control D1/Data D1**：传身份、租户路由、评论和策略状态。计划保证 scope-first repository、复合 site 条件、参数绑定、D1 batch 与最小权限 binding；Control/Data 不做跨库原子事务假设。
- **Browser -> Assets Worker -> R2 quarantine/public objects**：传不可信字节、媒体 metadata 和 asset token。计划保证流式 byte/pixel cap、magic-byte 解码、主动格式拒绝、EXIF 清除、quarantine/finalize 状态机和独立 asset origin。
- **D1 outbox -> Queue -> Jobs Worker**：传 event/delivery ID 与定位信息。Queue 至少一次；计划保证 schema version、幂等键、lease、有限重试、DLQ 和从授权后的当前状态重新加载。
- **Jobs/API -> 外部 provider**：传最小化评论摘要、通知正文、recipient 或 challenge 数据。计划保证固定 provider registry、专用 egress policy、timeout、response cap/schema、预算 reservation、secret redaction 和数据传输政策。
- **运维/CI -> Cloudflare/npm**：传 secrets、bindings、migration 与签名产物。计划保证环境隔离、短期发布凭据、冻结 lockfile、SBOM、provenance、双人高风险评审和可回滚发布。

#### Diagram

```mermaid
flowchart LR
  Internet["Visitors and host sites"] --> SDK["Embed SDK"]
  AdminUser["Administrators"] --> Admin["Svelte Admin"]
  SDK --> API["API Worker"]
  SDK --> Auth["Auth popup"]
  Auth --> API
  Admin --> API
  API --> Cache["Public body cache"]
  API --> Control["Control D1"]
  API --> Data["Data D1 shards"]
  SDK --> Assets["Assets Worker"]
  Assets --> R2["R2 buckets"]
  Data --> Queue["Queues"]
  Queue --> Jobs["Jobs Worker"]
  Jobs --> Providers["External providers"]
  API --> Providers
  CI["CI and operators"] --> API
  CI --> Admin
```

## Assets and security objectives

| Asset | Why it matters | Security objective (C/I/A) |
| --- | --- | --- |
| Tenant boundary、membership、RBAC | 越权会暴露或破坏其他客户全部数据 | C/I |
| 密码 hash、session、OAuth token、guest capability | 泄漏可导致账号或评论控制权接管 | C/I |
| Signing/envelope/bootstrap/provider keys | 可伪造身份、解密通知目标或接管部署 | C/I/A |
| 评论、pending、revision、举报和附件 | 包含公开内容、未公开内容和潜在敏感信息 | C/I/A |
| 邮箱、IP 派生值、通知目标、actor 关联 | 可识别个人并造成骚扰或外部账号暴露 | C/I |
| 审核 policy、decision、report/appeal | 决定内容可见性与用户处置，误改会伤害用户 | I/A |
| Outbox、Queue、delivery/idempotency state | 丢失或重复会漏通知、轰炸用户或破坏状态 | I/A |
| D1/R2/Worker/AI/邮件预算 | 无界消耗会让租户或整个平台不可用并产生费用 | A |
| Audit/security events 与每日摘要 | 事件调查、滥权检测和合规证明依赖其完整性 | I/A |
| 备份、deletion ledger、恢复密钥 | 决定灾难恢复以及删除数据不会在恢复后复活 | C/I/A |
| npm 包、Worker artifact、lockfile、CI identity | 供应链失陷可影响所有接入站点 | C/I |
| 平台域名与邮件信誉 | 恶意租户可借 Blua 发送垃圾/钓鱼并连带封禁其他租户 | I/A |

## Attacker model

### Capabilities

- 未认证远程攻击者可从任意网络直接请求公开 API，伪造非浏览器 `Origin`，枚举公开 ID，并并行创建站点内 guest 身份。
- 恶意评论者可提交任意 Unicode、Markdown、URL 和候选图片，反复重放 token/request，并控制自己的宿主页面 JavaScript。
- 已登录评论者可持有合法 site-scoped token；恶意租户管理员可合法配置站点、模板、provider target、导入数据和执行批量审核。
- 攻击者可利用 NAT、IPv6 轮换、代理网络和多个站点分散流量；可以故意触发 AI、邮件、R2、搜索和 Queue 成本。
- 外部 provider 可能超时、返回恶意/超大响应、被错误配置或泄漏发送给它的数据；依赖包或 npm 发布身份可能被攻陷。
- 审核员可看到待审内容并执行授权范围内的破坏性动作，因此内部滥用和凭据失窃均在范围内。

### Non-capabilities

- 不假设攻击者已控制 Cloudflare account、Worker secret、CI 管理员或另一个租户的 owner 凭据；获得这些能力本身是需要防止和检测的目标。
- 不假设可突破 Cloudflare isolate、D1/R2 平台隔离或 TLS；应用仍需防错误 binding、cache key、IAM 和业务授权。
- 普通租户不能上传服务器代码、修改构建时 provider registry 或任意指定 R2 key。
- 评论内容不会被赋予 LLM 工具、网络或数据库权限；若未来添加 agentic moderation，必须重新建模。

## Entry points and attack surfaces

| Surface | How reached | Trust boundary | Notes | Evidence |
| --- | --- | --- | --- | --- |
| Public bootstrap/comments/stats | Internet GET | Internet -> API/cache | Cache poisoning、BOLA、身份投影泄漏 | `.agents/06-api-and-events.md` §2-3 |
| Comment/vote/view mutation | Internet POST/PATCH/DELETE | Internet -> API/domain | schema、mass assignment、重放、fan-out | `.agents/06-api-and-events.md` §2.2, §4 |
| Guest/session/viewer endpoints | SDK token | Host origin -> API/auth | token theft、scope confusion、私有 cache | `.agents/06-api-and-events.md` §2.4-2.5 |
| Better Auth/admin login | First-party browser | Internet -> auth/admin | 撞库、枚举、CSRF、session fixation | `.agents/08-auth-security-moderation.md` §2 |
| OAuth popup/code exchange | Host page + provider redirect | 多 origin -> auth/API | mix-up、replay、`postMessage` 泄漏 | `.agents/08-auth-security-moderation.md` §3 |
| Markdown/KaTeX/rendering | Comment create/import | Untrusted text -> parser/DOM | XSS、parser complexity、链接追踪 | `.agents/04-module-design.md` §3.5 |
| Upload/finalize/object read | Browser bytes | Internet -> asset/R2 | polyglot、像素炸弹、active content | `.agents/05-domain-and-data.md` §4.9, §7 |
| Provider config/test/send | Admin/Jobs | Tenant -> egress/third party | SSRF、secret theft、消息注入 | `.agents/09-notifications.md` §7-10 |
| Moderation providers/LLM | Comment event | Data plane -> third party | prompt bypass、privacy、cost | `.agents/08-auth-security-moderation.md` §10 |
| Import/export/search | Admin/job/object | Tenant files -> parser/D1/R2 | archive bomb、formula/HTML、resource exhaustion | `.agents/05-domain-and-data.md` §7-9 |
| Queue/scheduled/DLQ replay | Cloudflare trigger/admin | Async boundary -> jobs | duplicate side effects、poison message | `.agents/10-cloudflare-operations.md` §6-7 |
| Logs/audit/diagnostics | All components/admin | Runtime -> operators | PII/secret leakage、log injection、tampering | `.agents/10-cloudflare-operations.md` §8 |
| CI/npm/SDK CDN artifact | Developer/release | Source -> users | dependency confusion、publish takeover | `.agents/12-project-plan.md` §4-6 |

## Top abuse paths

1. **跨租户 BOLA 与 cache confusion**：攻击者从自己的站点获得合法 comment/page ID 格式 -> 在另一个 `siteKey` 下替换 ID 或过滤字段 -> 某 repository 忘记 `site_id` 条件，或 cache key 缺少 site/config/content version -> 读取 pending、修改评论或污染另一个站点的响应。
2. **共享 bootstrap 身份泄漏**：受害者携带 guest/bearer/consistency token 请求 bootstrap -> Worker 把含 `viewer`、capability 或作者 pending 的 body 放入共享 cache -> 后续匿名用户命中 -> 获得身份投影或未发布内容。
3. **管理员接管**：攻击者撞库或钓鱼得到密码 -> 绕过/未强制 TOTP，利用长 freshness 或延迟撤销的 cookie cache -> 添加 owner、替换 provider secret、扩大 Origin -> 持久控制租户并外带数据。
4. **跨站 OAuth token 窃取**：恶意宿主启动合法 popup -> 利用宽松 redirect、issuer mix-up、错误 `postMessage` target/source 或重复 exchange code -> 获取绑定其他 origin/site 的 token -> 冒充评论者或关联错误账号。
5. **存储型 XSS 链**：提交混淆 Markdown/KaTeX/URL 或导入旧 HTML -> sanitizer/renderer 版本差异保留危险节点 -> 内容进入 embed、管理详情或通知预览 -> 窃取宿主页面数据、SDK bearer 或管理员会话可用操作。
6. **上传与媒体攻击**：声明小型图片但上传 polyglot/超大像素/带 GPS EXIF 的对象 -> finalize 只信 MIME 或未重编码 -> 对象以 inline/错误 Content-Type 提供 -> 触发内存/CPU 消耗、主动内容执行或隐私泄漏。
7. **SSRF 与 DNS rebinding**：租户配置 Bark/custom webhook 或评论嵌入外部媒体 -> 仅在保存时解析一次 hostname -> DNS/redirect 改向 metadata、私网或管理接口 -> Jobs Worker 带平台网络身份发请求并回传差异信号。
8. **Denial-of-wallet fan-out**：攻击者创建大量 guest、mention/recipient、附件和相似但不相同文本 -> 绕过 POP-local 粗限流与缓存 -> 每条触发 LLM、R2、Queue 和多渠道通知重试 -> 消耗部署预算并损害邮件信誉。
9. **恶意租户作为发送基础设施**：攻击者创建/控制站点并验证低价值域名 -> 导入诱导内容、批量触发回复/提及或配置 webhook -> 使用平台共享 sender/provider 发送钓鱼 -> 整个平台域名、IP 和 provider 账号被封禁。
10. **Trust & Safety/审核滥用**：攻击者发布 doxxing、威胁或违法链接并组织恶意举报；或被盗审核员账号批量删除/恢复、查看敏感 pending -> 用户受现实伤害，同时攻击者试图篡改审计或利用恢复让已删除数据复活。

## Threat model table

| Threat ID | Threat source | Prerequisites | Threat action | Impact | Impacted assets | Existing controls (evidence) | Gaps | Recommended mitigations | Detection ideas | Likelihood | Impact severity | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TM-001 | 外部用户、恶意租户 | 任一查询/命令接受用户 ID 或 filter | 利用 BOLA/BFLA、mass assignment 或漏掉 `site_id` 的 join/FTS 查询跨租户读写 | 全租户内容、成员或配置泄漏/破坏 | 租户边界、PII、配置 | **计划**：`SiteScope` 首参数、复合条件、Policy Enforcement、strict DTO；`.agents/04-module-design.md` §3.11/§5/§6 | 尚无 repository/schema/route/job 实现和跨租户生成式测试证据 | 从认证上下文构造 scope；DTO 显式 pick；资源 query 始终 `(site_id,id)`；跨租户生成式测试覆盖每个 endpoint/job | `scope_mismatch`、跨站 ID 探测率、admin policy deny；禁止记录原 ID 明文 | 高：大量公开 opaque ID 和多模块均依赖一致 scope | 高：可形成系统性跨客户泄漏 | critical |
| TM-002 | 外部用户、共享缓存 | 公共响应混入 viewer/pending，或 cache/CORS 次序错误 | 命中错误站点、来源、renderer 或身份的缓存对象 | 身份、pending、错误 ACAO 泄漏；内容污染 | viewer、未发布内容、租户边界 | **计划**：已在设计中拆分 public bootstrap/private overlay并定义 Origin-before-cache；`.agents/03-system-architecture.md` §5/§8，`.agents/06-api-and-events.md` §3 | 尚无实现、真实 Cache Rule/CDN 配置、跨 POP/Origin invariant tests；未来回归仍可能重新混入身份字段 | credential/consistency 读一律 `private,no-store`；body-only cache；key 含 site/page/sort/cursor/API/renderer/config/content version；逐请求生成 CORS header | cache partition canary、`Age`/cache-status 与 auth-presence 对账、跨 origin synthetic probes | 高：缓存和身份组合易回归 | 高：跨访客/跨租户泄漏 | critical |
| TM-003 | 撞库者、被盗管理员设备 | 获得密码或活跃 session | 绕过 MFA/freshness，提升角色、轮换 key、导出或删除站点 | 租户完全接管和持久化 | 管理身份、secret、全部站点数据 | **计划**：no-signup、全 privileged TOTP、5 分钟级 freshness、即时 revoke、backup code保护与双人 break-glass；`.agents/08-auth-security-moderation.md` §2 | Better Auth 当前版本组合、2FA存储扩展、cookie-cache绕过和恢复流程尚无实现/演练证据 | 所有 privileged user 强制 TOTP；恢复码逐个 hash 或 envelope 加密；敏感操作直接查 session/revocation；静态 canonical auth URL；禁用 `trustedProxyHeaders`；双人 owner/secret/删除控制 | 登录失败族、MFA reset、fresh denial、角色/key/export 异常；会话族重用告警 | 中：密码攻击常见，MFA 可显著降概率 | 高：可控制整个租户或部署 | critical |
| TM-004 | 恶意宿主、OAuth 攻击者 | 能启动登录或控制 redirect/opener 页面 | state/code replay、mix-up、开放 redirect、JWT alg/aud/iss/kid 混淆 | 评论者冒充、账号错误关联、token 外泄 | OAuth 身份、embed token | **计划**：RFC 9700 exact redirect/issuer、PKCE/state/nonce、一次性 code、exact postMessage和严格JWT；`.agents/08-auth-security-moderation.md` §3 | 签名算法/库、key store、rotation/replay transaction和真实 provider浏览器矩阵尚未实现验证 | issuer 绑定 transaction；JWT alg allowlist、aud/iss/exp/nbf/kid；未知 kid fail closed；jti/family replay；postMessage 校验 origin+source+state | exchange replay、issuer mismatch、unknown kid、refresh family reuse、异常 origin | 中：需要协议实现缺陷但攻击面跨站复杂 | 高：身份冒充和持久 token 盗用 | high |
| TM-005 | 评论者、导入文件 | 不可信内容进入 renderer/sanitizer/通知 | 通过 Markdown、KaTeX、URL、SVG/HTML 或 sanitizer 版本差异执行 stored XSS | 宿主和管理端账号操作、SDK token 或页面数据被盗 | 内容完整性、会话、宿主站点 | **计划**：AST allowlist、复杂度 cap、KaTeX strict、SafeCommentHtml/Trusted Types、管理端严格 CSP与版本化重渲染；`.agents/07-sdk-and-admin.md` §5/§8/§9.4，`.agents/11-technical-research.md` §5 | 尚无 renderer/sanitizer/TT/CSP实现、历史fixture和Worker CPU/XSS corpus证据 | 禁 raw HTML；URL protocol/domain policy；AST node/depth/time cap；KaTeX strict/trust=false；管理端 nonce CSP；sanitizer 更新全 corpus + 版本化重渲染 | CSP/TT violation report、sanitizer reject reason、异常 renderer CPU；XSS canary | 高：评论系统持续接收主动输入 | 高：可跨越评论到宿主/管理员 | critical |
| TM-006 | 上传者、导入者 | 可提交候选图片/对象 | polyglot、SVG/active format、像素炸弹、解码器 DoS、EXIF/GPS 泄漏或路径越权 | Worker 成本/崩溃、XSS、用户位置泄漏 | R2、可用性、隐私 | **计划**：reservation/quarantine、完整decoder、byte/pixel/frame/CPU cap、主动格式拒绝、metadata清除与安全衍生图；`.agents/15-abuse-and-trust-safety.md` §10 | Worker兼容decoder/transform、格式上限、隔离服务回退和攻击corpus尚未通过SP-15 | 默认只接受经验证的raster策略子集；拒绝 SVG/HTML/PDF；流式 compressed cap；移除 EXIF；生成安全衍生图；下载 disposition/nosniff/CSP sandbox | decode reject 分类、compression ratio、像素/CPU、同 hash 跨 actor 突发、quarantine age | 高：公开上传易被自动化 | 中到高：取决于是否错误 inline 提供 | high |
| TM-007 | 恶意租户、评论者 | 系统访问自定义 URL 或远程媒体 | URL parser 差异、redirect 或 DNS rebinding访问私网/保留地址 | 内部服务探测、凭据/数据泄漏、成本放大 | 平台网络、provider secret、可用性 | **计划**：固定provider优先、typed EgressBroker、每跳/response cap，无法控制实际目标则禁custom endpoint；`.agents/08-auth-security-moderation.md` §13.2 | Cloudflare fetch实际目标约束/DNS pinning尚未由SP-14证明，Bark/custom/remote media因此是条件功能 | 远程媒体禁直连或经受控 proxy；验证每跳、禁 IP literal/userinfo/非标准端口；无法 pin resolution 时固定allowlist或不发布 | egress destination hash、redirect/deny reason、异常响应 size/latency、canary private ranges | 中：需要可控 URL，但租户配置属于攻击面 | 高：可跨网络信任边界 | high |
| TM-008 | 自动化攻击者、恶意租户 | 可制造评论、搜索、上传、导入和通知事件 | 绕过 POP-local 限流，触发 AI/邮件/Queue/R2/FTS fan-out 和重试 | 账单、配额、SLO、其他租户可用性损失 | 计算/存储/外部预算 | **计划**：持久usage reservation、recipient/channel/Queue hard cap、site/provider/deployment kill switch；`.agents/15-abuse-and-trust-safety.md` §6，`.agents/09-notifications.md` §15 | ledger/DO并发实现、具体阈值、跨POP负载和fail-mode尚无SP-16证据 | 粗边缘限流 + application ledger；调用前原子 reserve、完成后 settle；site/actor/IP/action 多维 cap；全局/provider/site kill switch | cost per accepted comment/site、reservation reject、queue amplification、AI/cache miss、recipient fan-out p99 | 高：匿名且经济激励明确 | 高：可造成跨租户停服与费用 | high |
| TM-009 | 恶意租户 | 能创建/控制站点和发送配置 | 使用共享邮件/推送身份发送垃圾、钓鱼或骚扰 | 域名/provider 封禁、用户伤害、平台信誉损失 | 发信信誉、provider account、用户 | **计划**：domain verification、site trust/probation、volume/recipient cap、suppression与outbound kill switch；`.agents/09-notifications.md` §15，`.agents/15-abuse-and-trust-safety.md` §12 | 官方托管模式尚未确认，准入/abuse contact/provider账号隔离和投诉运营均无实际流程证据 | 新租户 probation/低 cap；sender/recipient verification；内容/URL safety；投诉 suppression；站点暂停、provider credential quarantine | complaint/bounce、recipient entropy、domain age/risk、volume step-change、同内容跨站发送 | 高：托管平台天然会被尝试滥用 | 高：共享信誉和现实用户受害 | high |
| TM-010 | 垃圾发送者、对抗样本作者 | 可控制多语言 Unicode 和模型输入 | 零宽/同形字/分词混淆、提示注入、模型规避或反馈投毒 | 垃圾、诈骗或恶意内容发布；误杀正常用户 | 内容安全、审核完整性 | **计划**：多视图Unicode/URL规范化、语言路由、结构化无工具LLM、版本化反馈与shadow/canary；`.agents/15-abuse-and-trust-safety.md` §4/§8 | 实际多语言标注集、阈值、provider privacy配置和drift/appeal数据尚不存在 | 保留原文但生成 NFKC/去零宽/confusable skeleton；模型无工具；反馈需授权和版本；边界样本 pending/appeal | normalize delta、未知语言、模型/规则分歧、override/appeal overturn rate、label drift | 高：规避持续发生 | 中：人审与 pending 可降低暴露 | high |
| TM-011 | 内容攻击者、组织化举报者、内部审核员 | 可发内容/举报或持有审核权限 | 骚扰、威胁、doxxing、恶意链接、违法内容、举报轰炸、选择性审查或批量破坏 | 现实人身伤害、法律风险、社区信任损失 | 用户安全、评论、report/appeal、审计 | **计划**：report/appeal/enforcement、restricted evidence、SLA、独立复核、敏感查看和双人高风险动作；`.agents/15-abuse-and-trust-safety.md` §11/§13 | 高敏感社区范围、法律/T&S owner、具体SLA和实际审核运营尚未确认/演练 | 分类 policy；公开立即遮蔽但保全最小证据；report rate/duplicate cap；申诉独立复核；高风险批量/导出双人；紧急升级 runbook | report burst/brigading、moderator action anomaly、sensitive-view audit、appeal overturn、time-to-safety | 高：评论平台核心滥用面 | 高：可能造成现实伤害 | high |
| TM-012 | 外部攻击者、恶意管理员、日志读者 | 错误配置、XSS、日志或导出包含 secret | 盗取 signing/envelope/OAuth/provider key 并伪造 token或发送消息 | 跨租户身份伪造、数据解密、外部账号接管 | 全部密钥和身份 | **计划**：Worker secrets、AES-GCM envelope、redaction；`.agents/08-auth-security-moderation.md` §7 | 缺 key custody、rotation/compromise matrix、最小 binding 和导出扫描证据 | 按 Worker/环境/用途分 key；AAD 绑定；密钥版本/轮换；只写 secret UI；redaction at source；secret scan；泄漏即 revoke/family invalidation；禁止 secret 进入 Queue/cache | decrypt/secret access audit、异常 key version、provider auth failure、secret-pattern telemetry | 中：需另一缺陷或内部权限 | 高：影响面可达整个部署 | critical |
| TM-013 | 依赖维护者、CI 攻击者、npm 账号攻击者 | 能污染依赖、构建或发布身份 | 发布恶意 SDK/Worker artifact 或 dependency confusion | 所有接入宿主页执行代码、服务端 secret/数据泄漏 | 构建产物、宿主站点、平台数据 | **计划**：frozen lock、install-script审查、SBOM、action pin、OIDC trusted publishing/provenance、artifact promotion和SRI；`.agents/17-security-verification-plan.md` §4.10 | 仓库/CI/npm组织尚未创建，无实际IAM、workflow、attestation或artifact可验证 | OSV/license review；GitHub Actions commit SHA；同一 checksum artifact 晋级；CDN immutable URL + SRI | npm owner/change、lockfile diff、provenance verify、unexpected network/build script、artifact checksum | 中：生态攻击现实但需供应链位置 | 高：SDK 进入大量第一方页面 | critical |
| TM-014 | 被盗管理员/Worker、恶意内部人员 | 能执行管理动作或写普通审计表 | 删除/改写审计、安全事件和 provider trace以隐藏行为 | 无法检测、归责或证明事件范围 | audit、security events、合规证据 | **计划**：append-only port、每shard hash chain、分离签名checkpoint、独立R2 Bucket Lock/sink与verifier；`.agents/16-privacy-compliance-and-incident-response.md` §10 | 尚无writer序列实现、audit key/IAM、Bucket Lock配置、外部sink和篡改演练证据 | 审计读取与管理写分权；高风险audit失败fail closed；清晰说明仅 tamper-evident | sequence gap、digest mismatch、审计 writer error、日志量骤降、clock skew | 中：需较高权限 | 高：放大所有事件影响 | high |
| TM-015 | 产品配置、第三方 provider、管理员 | 过量收集、超期保留或跨境发送 | 将邮箱/IP/正文/举报发送给 AI、导出或日志；DSR 删除不完整 | 隐私侵害、监管和合同风险 | PII、pending、通知目标、导出 | **计划**：processing inventory、字段purpose/retention、DSR/deletion steps、subprocessor/region profile和provider deletion；`.agents/16-privacy-compliance-and-incident-response.md` §4-§9 | 托管法律角色/地区/高敏感范围未确认，无真实DPA/provider配置/DSR执行和删除证据 | AI/egress按privacy profile；外部媒体代理；法律 hold；部署级上限；subprocessor change process | retention backlog、DSR SLA、provider egress volume、region mismatch、导出下载异常 | 中：多系统漂移很常见 | 高：可能涉及多租户个人数据 | high |
| TM-016 | 灾难、操作员、攻击者 | 备份密钥丢失、owner 全锁、恢复旧快照 | 无法恢复，或恢复后已删除/封禁数据重新出现；break-glass 被滥用 | 长期停服、隐私删除失效、重新伤害用户 | 备份、deletion/suppression、admin access | **计划**：分离backup key、双人break-glass、独立deletion/suppression recovery overlay、maintenance restore与notification reconcile；`.agents/16-privacy-compliance-and-incident-response.md` §7.3/§13.6/§15 | 无实际备份/key escrow、全owner锁死、删除前快照恢复和RPO/RTO演练证据 | 定期decrypt/restore；先重放ledger再开流量；旧delivery先reconcile；季度锁死演练 | backup age/decrypt test、restore suppression count、break-glass use、owner/MFA coverage | 中：低频但操作复杂 | 高：全局不可用或删除失效 | high |

## Criticality calibration

本模型中的优先级按“公网、多租户托管、当前仅有计划控制”校准。设计中存在控制会影响建议，但在有实现测试前不降低固有风险。

| Priority | Blua 中的定义 | 示例 |
| --- | --- | --- |
| critical | 可远程导致系统性跨租户泄漏、管理员/签名根接管，或供应链代码进入大量宿主页；通常必须阻止 MVP/RC | 公共 cache 泄漏 viewer/pending；漏 `site_id` 的管理 mutation；恶意 npm SDK 或 signing key 泄漏 |
| high | 可导致单租户完全破坏、现实用户伤害、重大 denial-of-wallet/信誉损失，或需要另一前置缺陷才能达到全局影响；必须有 owner 和发布前关闭 | stored XSS；SSRF；恶意租户发信；doxxing/审核员滥权；恢复后删除数据复活 |
| medium | 影响受限、可快速恢复、需要较强权限或已有控制显著限制扩散；可在有时限的风险接受下进入 pilot | 单站短时搜索耗尽；不含 PII 的有限日志污染；被限流的重复投票操纵 |
| low | 低敏感信息、低频噪声或有明确自动恢复且不能越过租户/身份边界；记录并按常规 backlog 处理 | 公开计数近似偏差；单次无副作用的 provider 诊断失败；已限长的错误文案枚举 |

任何涉及未成年人/高敏感社区、真实威胁或大规模官方托管的条件成立时，TM-009、TM-011、TM-015 至少上调一级。任何可证明的强制 MFA、全 endpoint scope tests、cache invariant tests 和签名 artifact promotion 通过后，才可在后续模型中下调相应 likelihood。

## Focus paths for security review

| Path | Why it matters | Related Threat IDs |
| --- | --- | --- |
| `.agents/03-system-architecture.md` | 公共/私有读取、缓存、egress 与预算边界的架构不变量 | TM-001, TM-002, TM-007, TM-008 |
| `.agents/05-domain-and-data.md` | 租户复合键、隐私字段、usage/report/deletion/audit 数据正确性 | TM-001, TM-011, TM-014, TM-015, TM-016 |
| `.agents/06-api-and-events.md` | API 鉴权、DTO allowlist、cache header、幂等和事件 replay | TM-001, TM-002, TM-004, TM-008 |
| `.agents/07-sdk-and-admin.md` | token storage、DOM 注入、SSR serialization、管理端 CSP | TM-002, TM-003, TM-005, TM-013 |
| `.agents/08-auth-security-moderation.md` | Better Auth、MFA、OAuth、Turnstile、secret 和审核决策 | TM-003, TM-004, TM-010, TM-012 |
| `.agents/09-notifications.md` | recipient 计算、provider egress、SSRF、模板注入与发信信誉 | TM-007, TM-008, TM-009 |
| `.agents/10-cloudflare-operations.md` | binding/IAM、Rate Limit/Cache 平台语义、备份、kill switch | TM-002, TM-008, TM-014, TM-016 |
| `.agents/17-security-verification-plan.md` | 把所有计划控制转为可复现发布证据 | TM-001 至 TM-016 |
| `apps/api-worker/src/`（计划） | 请求中间件次序、scope 构造、auth/cache 分流将是最高风险实现 | TM-001, TM-002, TM-003, TM-004 |
| `apps/assets-worker/src/`（计划） | 字节解析、quarantine、响应头和对象授权 | TM-006, TM-007 |
| `apps/jobs-worker/src/`（计划） | Queue replay、provider egress、预算和通知 fan-out | TM-007, TM-008, TM-009 |
| `packages/domain/src/policy/`（计划） | BFLA、moderation、abuse 和 privacy policy 的统一执行点 | TM-001, TM-010, TM-011, TM-015 |
| `packages/providers/src/`（计划） | 外部输入/输出、secret、SSRF 和 error classification | TM-007, TM-008, TM-012 |
| `packages/embed/src/`（计划） | safe HTML、Trusted Types、token 生命周期和宿主页边界 | TM-002, TM-004, TM-005 |
| `migrations/`（计划） | 复合租户约束、审计连续性和删除/usage ledger 的最终防线 | TM-001, TM-014, TM-016 |

## Quality check

- [x] 已覆盖公开/管理/auth/upload/import/provider/Queue/CI 等已发现入口。
- [x] Internet、跨 origin、admin、D1/R2、async queue、外部 egress 和供应链边界均至少映射到一项威胁。
- [x] 已区分运行时、CI/发布以及 examples/tests；未把计划目录描述为现存代码。
- [x] 已记录用户尚未确认的托管、高敏感社区和数据驻留假设，并给出条件性优先级。
- [x] 所有“现有控制”均明确为文档中的计划控制；实现后必须用测试、配置和部署 evidence 重评。
