# 安全验证计划与发布门禁

> 状态：Draft v0.1  
> 当前事实：仓库尚无实现代码、CI 或部署；本文所有测试和门禁均为必须实现的验收要求，而不是已通过的结果。

## 1. Assurance 目标

- 以 OWASP ASVS 5.0 Level 2 作为 Web/API 基线；管理员身份、租户隔离、token/signing key、restricted safety evidence、备份与恢复采用更接近 Level 3 的验证强度。
- 使用 OWASP API Security Top 10 2023 验证 BOLA、BFLA、资源消耗、业务流滥用、SSRF 和 inventory/config 风险。
- 管理密码、MFA、session、恢复和 reauthentication 参考 NIST SP 800-63B-4；OAuth 2.0 授权流程参考 RFC 9700。
- 每项 critical/high threat 必须对应自动测试、配置 evidence、人工评审或演练；只有文档/代码存在不算控制已验证。
- 安全验证覆盖 runtime、Cloudflare 配置、异步任务、供应链和运营恢复，不把 WAF/Turnstile 当作应用授权替代品。

## 2. Evidence model

每项发布 evidence 使用固定记录：

```text
control/test ID
threat IDs and requirement IDs
commit + artifact checksum + deployment version
environment and config fingerprint with secrets redacted
test dataset/corpus version
command or workflow run URL
expected result and observed result
owner/reviewer/time
failure or exception ID and expiry
```

规则：

- 自动测试失败时不能用重复运行到偶然通过替代修复；flaky security test 视为门禁故障。
- screenshot、手工口头确认和“WAF 已开”不能单独证明授权、缓存隔离或数据删除。
- production-like 测试使用 synthetic accounts/content/recipient 和 sink provider，不复制 production PII。
- 涉及真实邮件/OAuth/Turnstile/Cloudflare binding 的 staging test 使用独立 key、域名和 allowlisted recipient。
- 证据本身不包含 secret、token、评论 payload、完整邮箱/IP 或 restricted safety content。

## 3. Verification layers

| Layer | 目的 | 执行频率 |
| --- | --- | --- |
| Type/lint/boundary | 阻止 `any` 逃逸、floating Promise、browser/server secret import、反向依赖 | 每 PR |
| Unit/property | policy、scope、token、parser、cursor、状态机和幂等不变量 | 每 PR |
| Repository integration | 真实 local D1/R2/Queue 中的租户约束、batch、migration 和对象流程 | 每 PR |
| API/contract | OpenAPI 正反例、auth/CORS/cache/header/body/DTO allowlist | 每 PR |
| Browser/E2E | 多 origin、popup、SSR/hydration、DOM XSS、admin session/MFA | PR 选集；nightly 全矩阵 |
| Provider/egress | timeout、schema、SSRF、idempotency、privacy 和 budget | nightly/staging |
| Fault/load | Queue replay、provider outage、热点/成本、restore、kill switch | nightly smoke；milestone 全量 |
| Static/supply chain | secret/SAST/dependency/license/SBOM/provenance/artifact | 每 PR/每 release |
| Manual AppSec/pentest | 业务逻辑、协议组合、配置和自动工具盲区 | MVP/RC 与高风险变更 |
| Operations exercise | key rotation、incident、admin lockout、backup/deletion restore | staging 按里程碑；季度生产流程演练 |

## 4. Required test matrix

### 4.1 Tenancy、authorization 与 mass assignment

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-TEN-001 | 为 page/comment/revision/vote/asset/report/appeal/notification/provider/audit/job 构造 site A/B 同 ID 和随机 ID；对每个 GET/mutation/job 测跨站访问 | 404/403 无可区分敏感细节；A/B 数据均未改变；repository query evidence 含 site scope | TM-001 |
| SEC-TEN-002 | 生成 Owner/Admin/Moderator/Analyst/Commenter/Guest/Service x 所有 admin operation 的 BFLA 矩阵 | server use case deny 与 UI 无关；最后 owner、owner role、secret/export/delete 权限正确 | TM-001, TM-003, TM-011 |
| SEC-TEN-003 | 在 create/update/bulk JSON 注入 `siteId`、`actorId`、`status`、`role`、`riskScore`、`shardId`、`objectKey`、`isOwner` 等字段 | strict schema 拒绝未知字段或 DTO allowlist 忽略且测试确认无状态变化 | TM-001 |
| SEC-TEN-004 | FTS、page merge、import ID map、notification recipient、asset relation 和 audit filter 的 join/site token 负向测试 | 结果 join 后再次校验 `site_id`；无跨站 count/timing oracle | TM-001 |
| SEC-TEN-005 | Service Binding/internal assertion 从公网伪造 header、host、route；SSR service token scope 越权 | 只有 runtime binding/受签 server credential 可用；公网 header 无效 | TM-001, TM-012 |
| SEC-TEN-006 | 并行修改 membership/config/comment，使用旧 entity version 和旧 membership session | `409` 或 authz deny；不发生 silent last-write-wins/撤权后写入 | TM-001, TM-003 |

除逐 endpoint table tests 外，使用 fast-check 或等效生成任意 site/resource/actor/operation 组合。每新增 route、repository method、job type 或资源表，必须在矩阵中注册；未注册 route 阻塞合并。

### 4.2 Public/private cache 与 CORS

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-CACHE-001 | 无 credential 的 public bootstrap，两个允许 Origin 依次请求同一 page | body 可复用但每次 ACAO 精确匹配当前 Origin；cache object 不存 ACAO/Vary 的请求态副本 | TM-002 |
| SEC-CACHE-002 | 依次带 Authorization、Cookie、guest token、consistency token、If-None-Match 请求 | 全部走 private path，`Cache-Control: private, no-store`；不读写 shared body cache | TM-002 |
| SEC-CACHE-003 | 作者请求含 pending/capability/viewer，再匿名/其他 actor/其他 site/origin 请求 | public bootstrap 永不含 viewer/pending；private overlay 不可被 304/shared cache 复用 | TM-002 |
| SEC-CACHE-004 | 变化 site/page/sort/cursor/API major/renderer/configVersion/contentVersion | 每一维改变均无法命中旧 body；无 key 字符串碰撞/未规范化 query 绕过 | TM-002 |
| SEC-CACHE-005 | 禁用 Origin 后，从已热 cache/预检再次请求；无 Origin server read 与伪造 browser mutation | Worker 先做当前 Origin policy；自动 CDN cache 不绕过 Worker；mutation 仍需 token/auth | TM-002 |
| SEC-CACHE-006 | Cache API soft-expiry/手工 SWR 并发、POP 间请求和 purge failure | 未宣称原生 SWR；stale body 仍满足 public-only invariant；正确性不依赖全局 purge | TM-002 |
| SEC-CACHE-007 | `ETag`/304 across actor/origin/content status changes | ETag 只代表 public representation；私有 overlay 不以公共 ETag 返回 | TM-002 |

必须对真实 staging custom domain/CDN route 执行，而不只测 local Worker；检查 Cloudflare 配置不会在 Worker 前自动缓存 API 响应。

### 4.3 Better Auth、管理员 MFA 与 session

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-AUTH-001 | 调用 Better Auth password sign-up endpoint、变体 content type 和 UI route | `disableSignUp` 在真实 handler 拒绝；无公开注册/代理旁路 | TM-003 |
| SEC-AUTH-002 | 不存在/存在邮箱的 login/reset/invite，比较 status/body/timing/rate | 对外结果不可用于可靠枚举；邮件只向真实目标发送；同一 rate policy | TM-003 |
| SEC-AUTH-003 | privileged user 首次/已有账号无 TOTP 登录 admin | 完成 password 后必须 enrollment/second factor；未完成不能访问 app/API | TM-003 |
| SEC-AUTH-004 | session age 超过敏感操作 freshness（目标不超过 5 分钟） | role/owner/origin/key/provider/MFA reset/export/delete/bulk sensitive action 要求重新验证 password+TOTP | TM-003 |
| SEC-AUTH-005 | password reset、role revoke、account disable、session revoke 后立即重放旧 Cookie | 敏感操作绕过/禁用 cookie cache 并直接验证 server session；旧 session 即时失败 | TM-003 |
| SEC-AUTH-006 | backup code 重用、数据库读取、日志/导出、rotation | 每码单次；只存逐码 hash或合规 envelope 密文；不明文进入 Better Auth 默认字段/日志 | TM-003, TM-012 |
| SEC-AUTH-007 | TOTP reset/recovery、最后 owner、全部 owner 锁死、break-glass | 身份重新验证、双人批准、短期 credential、完整 audit；不直写 password hash | TM-003, TM-016 |
| SEC-AUTH-008 | CSRF/Origin：跨站 form/fetch、`null` Origin、forwarded host/proto spoof | Better Auth CSRF/Origin 不关闭；静态 canonical `baseURL`；不启 `trustedProxyHeaders`；只信 Cloudflare 提供的 client IP header | TM-003 |
| SEC-AUTH-009 | Better Auth rate storage 在多 isolate/重启后 | 使用 database/custom storage，不依赖 Worker memory；粗 WAF/RL 与应用登录 budget 同时存在 | TM-003, TM-008 |

管理员 1.0 不启用会绕过 TOTP gate 的 passkey 直接登录。Passkey 作为 P2 spike，只有在 Better Auth 当前版本能证明 password/passkey 后仍执行统一 privileged step-up、恢复和撤销语义时才可发布。

### 4.4 OAuth popup、embed token 与 JWT

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-OAUTH-001 | state/nonce/PKCE 缺失、错误、复用、并行 tab 混淆 | transaction 与 tab/site/origin/provider 绑定；原子单次消费 | TM-004 |
| SEC-OAUTH-002 | redirect URI 大小写、编码、query、subdomain、开放 redirect 变体 | 与预注册 exact URI 比较；不使用 prefix/wildcard | TM-004 |
| SEC-OAUTH-003 | provider issuer/mix-up、同一 code 送错误 provider callback | transaction 记录 issuer/provider；callback exact issuer/code endpoint 校验 | TM-004 |
| SEC-OAUTH-004 | `postMessage('*')`、错误 event origin/source window/state、opener 被替换 | popup target exact origin；SDK 同时校验 origin、source、state；错误全部拒绝 | TM-004 |
| SEC-OAUTH-005 | exchange code 过期/重复/site/origin/verifier 不匹配 | 原子消费；60 秒级短 expiry；无详细 oracle | TM-004 |
| SEC-TOKEN-001 | JWT `alg=none`、HS/RS confusion、非 allowlist alg、额外 header | verifier 使用配置的单一/明确 allowlist 算法，不服从攻击者选择；全部 fail closed | TM-004, TM-012 |
| SEC-TOKEN-002 | aud/iss/sub/site/origin/scope/iat/nbf/exp 缺失或错误、clock skew 边界 | 全 claim 严格验证；scope/site/origin 与请求重新比对 | TM-004 |
| SEC-TOKEN-003 | 未知/重复 `kid`、current/previous key rotation、旧 key 过期 | 未知 kid 不远程任意取 key；受控 key set；rotation overlap 后旧 token 失败 | TM-004, TM-012 |
| SEC-TOKEN-004 | access/session refresh 重放、并发 refresh、logout 后 replay | family rotation 原子；旧 refresh reuse 撤销 family并产生 security event | TM-004 |
| SEC-TOKEN-005 | token 出现在 URL、referrer、DOM、SSR、analytics、error/log | secret scan/e2e 记录均无 token；只用 Authorization/header或受控 storage | TM-004, TM-012 |

签名算法、key source 和 rotation 窗口在 ADR 中冻结；优先使用 Worker Web Crypto 支持并经过兼容测试的非对称算法。任何 validator library 升级重新运行完整 negative corpus。

### 4.5 Stored XSS、CSP、Trusted Types 与 parser limits

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-XSS-001 | OWASP/custom Markdown corpus：raw HTML、事件属性、URL scheme、entity/double encoding、mXSS、DOM clobbering | server safe HTML 无可执行节点；embed/admin/notification 均按上下文安全 | TM-005 |
| SEC-XSS-002 | sanitizer/renderer server-client 版本差、SSR hydration、历史 revision/imported HTML | client 不信旧 HTML；renderer version gating/re-render；无 hydration DOM mutation XSS | TM-005 |
| SEC-XSS-003 | KaTeX 宏、`\html*`、信任命令、深度/长度/CPU bomb | `trust=false`、strict、macro/depth/time cap；失败纯文本且 Worker CPU有界 | TM-005, TM-008 |
| SEC-XSS-004 | display name、URL、alt、mention、FTS snippet、audit reason、provider error 进入 HTML/attribute/JSON/script | 每个 sink 使用正确 encoder；不拼 raw HTML；SSR JSON safe serialize | TM-005 |
| SEC-XSS-005 | 管理端 CSP/Trusted Types violation corpus | production CSP 无 `unsafe-eval`，script nonce/hash；`object-src 'none'`、`base-uri 'none'`、严格 `frame-ancestors`；支持环境要求 Trusted Types | TM-005 |
| SEC-XSS-006 | auth popup 与 asset origin CSP/header | popup `frame-ancestors 'none'`/no-store；asset `nosniff`、受限 CSP/disposition；SVG/HTML 不 inline | TM-005, TM-006 |
| SEC-XSS-007 | 外部图片/avatar/link tracking | 默认不产生浏览器第三方 media request；proxy/fallback 符合 referrer/size/type policy | TM-005, TM-007, TM-015 |

Embed 无法替宿主设置 CSP；发布 integration CSP guide，并保证 SDK 不要求 `unsafe-eval` 或通用 `unsafe-inline`。管理端与 auth popup 是 Blua 可控制的 origin，CSP/Trusted Types violation 在 staging 作为门禁。

### 4.6 Upload、object 与 import

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-UP-001 | MIME/extension/magic 不一致、polyglot、SVG/HTML/XML/PDF/zip、截断图 | allowlist decoder 决定类型；主动/容器格式拒绝且 quarantine 不公开 | TM-006 |
| SEC-UP-002 | 超 Content-Length、chunked 超限、像素炸弹、超 frame、压缩比和 transform timeout | 流中 byte cap + pixel/frame/CPU cap；reservation settle；内存有界 | TM-006, TM-008 |
| SEC-UP-003 | EXIF/XMP/IPTC/GPS/嵌入缩略图 | public derivative metadata 清除；原图不 public；fixture scan 通过 | TM-006, TM-015 |
| SEC-UP-004 | upload/asset token 跨 site/actor、过期、重复、对象 key/path traversal | server-generated key；token 一次且 scope-bound；无 object-existence oracle | TM-001, TM-006 |
| SEC-UP-005 | Range/HEAD/ETag/Content-Type/Disposition/cache 对 public/private/quarantine object | 状态/权限正确；private export no-store；immutable key 不被覆盖 | TM-002, TM-006 |
| SEC-IMP-001 | JSONL 超行/深度/字段、zip/archive bomb（若支持）、重复 old ID、恶意 HTML/URL | streaming cap、strict schema、dry-run、ID scope；内容走当前 renderer/sanitizer | TM-001, TM-005, TM-006, TM-008 |
| SEC-IMP-002 | import/backfill/restore 产生 notification/outbox | 默认 suppress historical notifications；重复 job 不放大 | TM-008, TM-009, TM-016 |

图片解码/重编码实现必须有 fuzz corpus 和实际 Worker CPU/memory 数据。若 runtime 内无法安全、有界解码，则缩小允许格式/尺寸，或使用经过隔离和配额控制的图像处理服务；不能只读 header 后把原图标记安全。

### 4.7 SSRF、egress 与 provider

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-SSRF-001 | IPv4/IPv6 literal、十进制/八进制/混合、localhost、link-local、private、multicast、unspecified、credential URL | parser/egress policy拒绝所有非允许表示 | TM-007 |
| SEC-SSRF-002 | 30x 每跳转私网/非 HTTPS/不同 host/超跳数、超大/慢 response | 每跳重新校验；timeout/response cap；不回传内部 body | TM-007, TM-008 |
| SEC-SSRF-003 | 受控 DNS rebinding：保存/预检时公网，连接时私网或多 A/AAAA | egress broker能绑定/验证实际 destination；若平台无法保证，该自定义 URL 功能不通过发布 | TM-007 |
| SEC-SSRF-004 | Bark/custom moderation/webhook/avatar/media/notification icon/action URL 全 inventory | 所有 fetch 经过同一 typed egress policy；无散落裸 `fetch(userUrl)` | TM-007 |
| SEC-SSRF-005 | provider 返回恶意 JSON/HTML/header、压缩 bomb、429/5xx/timeout/unknown | schema/size/timeout/error classification；secret/raw body 不进 log/UI | TM-005, TM-007, TM-012 |

固定官方 provider host 优先。多租户自定义 endpoint、remote media proxy 和 self-hosted Bark 在 DNS rebinding spike 没有可验证方案前必须 feature-gated/off，而不是以“已解析 DNS 并禁止私网”宣布安全。

### 4.8 Abuse、cost、Queue 与通知

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-ABUSE-001 | 多 POP/proxy/IPv6/guest/site 并发，绕过 edge Rate Limit | application usage/fan-out budget 仍限制昂贵阶段；不依赖 POP-local 计数作 hard cap | TM-008 |
| SEC-ABUSE-002 | 同评论做 Unicode confusable/零宽/bidi/混合 script/percent URL 变体 | risk views识别差异且 public source不被错误改写；多语言误伤样本通过 | TM-010 |
| SEC-ABUSE-003 | prompt injection、schema poison、超 token、模型 429/timeout、budget 耗尽 | 模型无工具；strict output；规则+pending 降级；无无限 retry | TM-008, TM-010 |
| SEC-ABUSE-004 | comment 含最大 mention/link/asset，管理员多 channel，重复 status event | recipient 去重和 hard cap；派生 delivery/Queue amplification 不超设计上限 | TM-008, TM-009 |
| SEC-ABUSE-005 | Queue 同 event 10x、consumer crash at each state、DLQ 重放、provider unknown；Cloudflare Email lifecycle重复/乱序/deferred/bounce/complaint | 一个 aggregate/state transition/delivery；accepted不冒充delivered；deferred不新发；未知结果不立即fallback；bounce/complaint suppression阻止fallback | TM-008, TM-009 |
| SEC-ABUSE-006 | 新站点未验证/probation，尝试真实 provider、自定义 egress、量级阶跃；触发 account级quota/suppression | domain verification/trust state/hard quota；site/provider/global kill switch生效；按真实共享blast radius隔离且身份邮件边界独立 | TM-009 |
| SEC-ABUSE-007 | report brigading、同 target 重复、reporter token轮换、恶意 reason | 去重/降权/limit，不自动删除；安全类别能优先 triage | TM-011 |
| SEC-ABUSE-008 | Moderator 批量删除/恢复、敏感查看、针对 actor；原 reviewer裁定申诉 | fresh MFA/双人 gate、sensitive access audit、独立 appeal reviewer；异常告警 | TM-011, TM-014 |
| SEC-ABUSE-009 | Kill switch 在评论、upload、AI、outbound、Queue/site 级启停/到期 | fail mode符合文档；无评论丢失/历史通知风暴；变更 audit/security event | TM-008, TM-009 |

负载报告必须包含 accepted comment 的 Worker CPU、D1 rows、R2 ops/bytes、Queue messages/retries、AI units/cost 和 notification deliveries，不能只报告 RPS/latency。

### 4.9 Privacy、audit、backup 与 incident

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-PRIV-001 | 自动扫描 public/API/log/cache/Blua Queue/export，放置 canary email/token/IP/comment；检查Cloudflare Email lifecycle Queue、GraphQL和preview | 每类只出现在允许存储；普通公开/日志/Queue无secret/PII canary；lifecycle PII只在专用短保留Queue并消费即最小化；production preview关闭 | TM-002, TM-012, TM-015 |
| SEC-PRIV-002 | 登录和 guest access/export/delete，含他人 thread/report/reviewer 数据 | 身份验证适度；导出完整但排除第三方/检测 secret；job 可审计 | TM-015 |
| SEC-PRIV-003 | 删除 actor/comment 后查询 D1/FTS/R2/cache/inbox/delivery/export/provider deletion | 全系统完成或明确 exception；tombstone 无身份/正文；幂等 | TM-015, TM-016 |
| SEC-PRIV-004 | 从删除前备份恢复到新资源 | maintenance mode先应用 deletion/suppression，再开放；无删除数据/通知复活 | TM-016 |
| SEC-PRIV-005 | retention/legal hold/DSR job 中断和重复 | cursor resume、scope准确、无通知；overdue/error 告警 | TM-015, TM-016 |
| SEC-AUD-001 | 修改/删除/插入 audit row、跳 sequence、替换 checkpoint | hash chain/daily signed digest verifier 告警；R2 lock 阻止保留期内覆盖/删除 | TM-014 |
| SEC-AUD-002 | 业务 Worker、Moderator、Admin 尝试管理 audit lock/key/retention | IAM/role 分离；高范围 export fresh MFA/双人审批 | TM-014 |
| SEC-REC-001 | current/previous backup key decrypt、全 owner TOTP丢失、break-glass | 在目标 RTO内恢复；双人、短期、全 audit；不直写 auth hash | TM-003, TM-016 |
| SEC-IR-001 | tabletop/故障注入：跨租户 cache、signing key、stored XSS、恶意租户发信、doxxing | severity/kill switch/evidence/communication/恢复 runbook 在目标时间执行 | TM-002, TM-005, TM-009, TM-011, TM-012 |

Bucket Lock 证据只能表述为阻止配置保留期内对象覆盖/删除的控制，并与签名、独立权限和外部摘要结合；测试/文档不得称其为绝对不可篡改。

### 4.10 Supply chain 与 release artifacts

| ID | Test | Expected evidence | Threats |
| --- | --- | --- | --- |
| SEC-SC-001 | clean environment install/build with network observation | 精确 package manager/version、`--frozen-lockfile`；无未批准 install script/network fetch | TM-013 |
| SEC-SC-002 | dependency/lockfile change | OSV/advisory/license/maintainer/package-name review；auth/runtime/parser major人工批准 | TM-013 |
| SEC-SC-003 | secret scan source/history/build/source map/npm tarball/Worker artifact | 无 secret/`.env`/fixture token；source map 发布策略明确 | TM-012, TM-013 |
| SEC-SC-004 | SBOM 和 provenance verification | Worker/admin/每个 npm 包有 CycloneDX/SPDX SBOM、checksum、可验证 build provenance | TM-013 |
| SEC-SC-005 | npm publish/CI compromise simulation | OIDC trusted publishing或短期 credential、MFA/最小 owner、protected environment、无长期 npm token | TM-013 |
| SEC-SC-006 | CDN/script distribution | immutable version URL、SRI、CORS、checksum；latest alias 不作为生产推荐 | TM-013 |
| SEC-SC-007 | CI action/container/tooling | GitHub Actions pin commit SHA、镜像 digest、最小 permissions、fork PR无 production secrets | TM-012, TM-013 |
| SEC-SC-008 | Artifact promotion/rollback | staging验证的同一 checksum晋级 production；签名/version可追溯；恶意 SDK有 deprecate/通知 runbook | TM-013 |

## 5. Cloudflare deployment verification

每环境以实际 `wrangler` schema/types 和 Cloudflare dashboard/API evidence 检查：

- API/jobs/assets/admin 使用独立 bindings、routes、secrets、Queue producer/consumer 和最小 Service Binding；staging/production 资源完全不同。
- API route 始终到 Worker，再由 Worker做 Origin/cache决策；没有绕过 Worker 的 cache rule 或公开 `r2.dev`。
- D1 control/data binding 与 generated `Env` 一致，业务代码不能由请求字符串选择任意 binding。
- R2 assets/private/audit-backup buckets 分离；private/export/quarantine 不公开 cache；audit digest bucket lock和权限按环境验证。
- Queue max retries、DLQ、consumer concurrency/batch、message size 和 poison handling 有故障注入证据。
- Rate Limit binding只作 coarse burst control；应用 hard budget/one-time token仍由持久状态保证。
- Turnstile test/prod widget、secret、hostname/action隔离，Siteverify从 Worker服务端执行。
- Cloudflare Email production `allowed_sender_addresses`、staging/remote `allowed_destination_addresses`、generated binding type、独立account/suppression边界、单recipient和全部错误映射有部署证据；production preview关闭，lifecycle Queue重复/乱序/redaction/DLQ通过。
- Workers Logs/observability sampling 在 redaction 后；高采样不会使 secret/PII进入平台。
- 兼容日期、flags、CPU/memory/body limits、D1/R2/Queue当前官方限制在发布时重新核对，不复制过期数字。
- Cloudflare account要求 phishing-resistant MFA、最小成员角色、API token scope、变更/登录告警和离职回收；break-glass由独立流程管理。

## 6. Security headers 与 browser policy baseline

### Admin/auth first-party pages

- `Content-Security-Policy`：默认拒绝，脚本只 self + request nonce/hash；`object-src 'none'`、`base-uri 'none'`、`form-action 'self'`、精确 `frame-src`（Turnstile/OAuth需要时）、`frame-ancestors 'none'`。
- 支持浏览器启用 `require-trusted-types-for 'script'` 和单一最小 `trusted-types blua` policy；先 Report-Only 收敛，再 enforce。
- `Referrer-Policy: no-referrer`（auth/admin敏感页面），`X-Content-Type-Options: nosniff`，合理 Permissions Policy。
- 所有 auth/管理/private响应 `Cache-Control: private, no-store`；含 session响应不得进入 public cache。
- HSTS 只在确认整个 registrable domain/subdomain、证书、回滚和长期影响后由运维 ADR启用，不作为应用代码默认盲开。

### Embed/assets

- Embed 不依赖 `unsafe-eval`，文档给出最小 `connect-src`、Turnstile frame/script和 asset/image来源。
- 外链使用 `noopener noreferrer` 和 UGC policy；默认不向第三方发送 referrer。
- 只有经过验证/重编码的安全 raster可 inline；其他对象 attachment + `nosniff` + sandboxed/deny CSP。

Header baseline以 integration test snapshot和主动负向浏览器测试验证，不仅比较字符串存在。

## 7. Fuzzing 与 corpus management

- Corpus版本化但不含真实用户/违法内容；高敏感样本使用合成结构/hash/provider官方测试集。
- Fuzz targets：URL/origin parser、cursor/JWT header/claims、Markdown/KaTeX、notification encoders、image metadata parser、JSONL importer、provider response schema、Unicode normalization。
- 每个生产安全缺陷添加最小回归样本；样本记录 threat/control ID，避免后来“清理无用 fixture”删除。
- Parser fuzz设 CPU/memory/input上限并运行 sanitizer；crash、hang、超预算和非确定性都算失败。
- Renderer/sanitizer升级运行旧全部 corpus、DOM snapshot和历史 fixture shadow rerender。

## 8. Manual review 与 pentest scope

MVP 前由非作者执行内部安全评审，RC 前由独立人员/外部团队进行 pentest。范围至少包括：

- 所有 public/admin/auth/upload/report/appeal/import/export/provider-test endpoints 和 OpenAPI inventory。
- 两个以上租户、所有角色、guest/embed/service/internal credential。
- 真实 CDN/cache/custom domains、OAuth providers、Turnstile、D1/R2/Queues 和至少一个真实 sandbox notification provider。
- SDK 在攻击者控制的宿主页面、SSR、React/Vue/Svelte adapter 和 admin DOM。
- Queue/job/scheduled/DLQ、backup/restore/deletion ledger 与 kill switches。
- npm package/Worker artifact、CI privilege 和 provider secret lifecycle。

测试规则明确禁止向真实用户发送通知、触碰 production restricted content、无界 DoS 或第三方未授权扫描。发现 critical/high 立即安全通道报告、止测受影响路径并进入 incident流程。

## 9. Release gates

### 9.1 Pull request gate

- type/lint/boundary、unit/property、repository/API contract、selected browser security tests通过。
- lockfile、migration、OpenAPI、event、permission、data inventory和provider config diff由 owner review。
- secret/SAST/dependency/license scan无未处理 blocker；新依赖说明维护、bundle、Worker兼容和install script。
- 新 route/job/table/provider必须登记 tenant/cache/authz/privacy/budget/log/DSR 测试。
- security exception未过期且不能覆盖 critical/跨租户/secret/数据删除问题。

### 9.2 M0 gate

- Better Auth no-signup、database/custom rate store、静态 baseURL/Origin/CSRF配置和 TOTP/freshness spike通过。
- Public bootstrap/private viewer contract和 Cache API行为在真实 staging route验证。
- OAuth popup PKCE/exact postMessage、JWT validator/rotation、R2 quarantine/decoder和 egress DNS rebinding给出明确 go/restrict/no-go。
- 依赖/SBOM/provenance、environment separation、secret inventory和 threat model owner建立。

### 9.3 MVP/Pilot gate

- SEC-TEN、SEC-CACHE、SEC-AUTH、SEC-XSS、SEC-UP、基础 SEC-ABUSE/PRIV 全部P0用例通过。
- 所有 privileged account覆盖 TOTP；恢复码/step-up/break-glass演练完成。
- report/appeal最小流程、site probation/outbound cap、AI/通知/R2预算和 kill switch可操作。
- staging backup restore到新资源，先重放 deletion/suppression且不重发通知。
- 无开放 critical/high security defect；medium必须有 owner、期限和 pilot暴露限制。

### 9.4 1.0 RC gate

- 全矩阵、全浏览器/框架、provider fault、fuzz、load/cost和独立 pentest完成。
- threat model TM-001 至 TM-016每项有 evidence或明确不适用批准；critical/high findings为0。
- SBOM/provenance/npm trusted publishing/SRI/artifact promotion可验证。
- DSR/retention、audit digest/Bucket Lock、key rotation、admin lockout、incident tabletop和恢复演练通过。
- 所有 ASVS L2适用项和选定L3项有 traceability；不适用项写理由/approver。

### 9.5 GA gate

- RC观察至少两个完整周，无未解释 auth/cache/tenant/abuse/security event；已知 limitation公开。
- production account IAM/MFA、backup freshness/decrypt、alert routing、on-call和provider abuse contact验证。
- 最近 restore/incident/kill switch evidence仍在有效期，且所有临时 security exception已关闭或重新批准。

## 10. Finding severity 与 exception

| Finding | Release policy |
| --- | --- |
| Critical | 立即阻塞所有受影响部署/发布；必要时启 kill switch/incident；不能接受例外 |
| High | 阻塞 MVP/RC/GA；仅在不暴露受影响功能的技术禁用下可继续无关开发 |
| Medium | 可由 Security + owner书面接受，必须有补偿控制、影响scope、owner、最多一个里程碑的expiry |
| Low | 进入普通backlog，仍需 owner/版本；重复低级可因系统性模式上调 |

Exception 必须包含 finding/threat/control、业务理由、受影响数据/租户、补偿控制、验证方式、到期和自动禁用/回退。到期默认 fail closed；不能通过反复改日期永久规避门禁。

## 11. Traceability 与持续复核

维护机器可读映射：

```text
TM threat -> FR/NFR -> architecture invariant -> code owner/path
          -> automated test IDs -> deployment evidence -> runbook
```

- 每个季度和重大 auth/cache/provider/data模型变更重新审阅威胁模型。
- Better Auth、Cloudflare runtime/storage、renderer/sanitizer、OAuth/JWT或LLM major升级触发 targeted regression和ADR。
- 每月核对 Cloudflare/Better Auth/provider官方文档、配额/类型/安全公告；发现平台语义变化更新文档和测试。
- 每个 incident、pentest high finding和跨租户 near miss必须添加 regression、更新 runbook和完成 closure verification。
- Security dashboard显示 test/evidence freshness、MFA coverage、backup restore age、open exception、retention backlog和critical provider/config drift，而不是只显示扫描漏洞数。

## 12. Official baselines

实现和发布时重新核对当前版本：

- OWASP ASVS 5.0.0: <https://owasp.org/www-project-application-security-verification-standard/>
- OWASP API Security Top 10 2023: <https://owasp.org/API-Security/>
- OAuth 2.0 Security Best Current Practice, RFC 9700: <https://www.rfc-editor.org/rfc/rfc9700>
- NIST SP 800-63B-4: <https://pages.nist.gov/800-63-4/sp800-63b.html>
- Cloudflare Worker Rate Limiting binding: <https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/>
- Cloudflare Turnstile Siteverify: <https://developers.cloudflare.com/turnstile/get-started/server-side-validation/>
- Cloudflare Cache API: <https://developers.cloudflare.com/workers/runtime-apis/cache/>
- Cloudflare R2 Bucket Locks: <https://developers.cloudflare.com/r2/buckets/bucket-locks/>
- Better Auth security: <https://www.better-auth.com/docs/reference/security>
- Better Auth session management: <https://www.better-auth.com/docs/concepts/session-management>
- Better Auth rate limiting: <https://www.better-auth.com/docs/concepts/rate-limit>
- Better Auth two-factor: <https://www.better-auth.com/docs/plugins/2fa>
