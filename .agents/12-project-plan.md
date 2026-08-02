# Blua 项目规划

## 1. 规划假设

估算基于以下团队：

- 1 名技术负责人/后端工程师。
- 1 名后端/平台工程师。
- 1 名 SDK/前端工程师。
- 1 名 Svelte 管理端/前端工程师。
- 兼职产品设计和 QA/安全支持。

4 名工程师可在约 20 周内从空仓库推进到 1.0 GA，前提是从 M0 起有兼职独立安全评审、Trust & Safety/隐私产品 owner 和发布前 pentest 能力。若这些角色完全由同一批工程师兼任，计划必须增加安全/运营缓冲或减少非核心 provider/UI scope。单人实现预计需要 45 到 60 周，且应减少并行 provider/框架适配，不能通过跳过安全、滥用治理、迁移或恢复来压缩时间。

当前目录是空仓库且尚未初始化 Git。M0 包括仓库、CI、Cloudflare staging 和工程基线搭建。

## 2. 工作流

### WS-1 Platform/API

负责：Hono Worker、contracts、request pipeline、D1/R2/Queue bindings、outbox、shard router、OpenAPI。

主要需求：FR-SITE、FR-COM、FR-ASSET、FR-DATA、NFR-PERF/REL。

### WS-2 Identity/Security/Moderation

负责：Better Auth、强制 TOTP/fresh session/recovery、admin bootstrap、RBAC、guest capability、social popup/JWT、Turnstile、rate/usage budget、moderation providers、secret crypto、egress policy。

主要需求：FR-ID、FR-MOD、NFR-SEC/ABUSE/PRIV。

### WS-3 SDK/Frameworks

负责：headless client、embed component、SSR、theme contract、React/Vue/Svelte packages、examples、accessibility。

主要需求：FR-UI、公开 API 集成、NFR-A11Y/COMPAT。

### WS-4 Admin

负责：SvelteKit、管理 IA、评论/审核/页面/成员/集成/审计/健康工作流。

主要需求：FR-ADM。

### WS-5 Notifications/Jobs

负责：Queue consumers、planner、email providers、Discord/Telegram/Bark、inbox、DLQ、scheduled jobs。

主要需求：FR-NOT、FR-SAFE-005/006、NFR-REL/OBS/ABUSE。

### WS-6 Quality/Operations/Docs

负责：CI、测试基础设施、load/security/accessibility、migration/backup/restore、runbooks、接入文档、release。

该工作流不是最后阶段才开始；每个 milestone 都有对应交付。

### WS-7 Trust & Safety/Privacy（跨工作流）

负责：abuse taxonomy、report/appeal/enforcement、site trust、审核员安全、processing inventory、DSR/retention/deletion、subprocessor/data-region、incident/breach 流程。

主要需求：FR-SAFE、FR-PRIV、FR-DATA-006 至 009、NFR-PRIV/SEC。

该工作流需要产品、安全/隐私和运营共同 owner；工程团队不能自行决定高度受限内容、未成年人、监管通知或跨境传输的最终法律政策。M0 必须冻结官方托管与数据敏感度假设，否则相应功能只能按最保守模式进入 pilot。

## 3. 工作拆分规则

Epic -> Capability -> Vertical slice -> Task/Test。每项必须关联需求 ID 和 milestone。

一条可交付 vertical slice 应同时包含：

- contract/schema。
- domain/use case。
- repository/provider adapter。
- API/consumer。
- SDK 或管理 UI（如适用）。
- unit/integration/e2e。
- logging/metrics/error handling。
- 文档/迁移/feature flag。

不按“先把所有表写完，再写所有 API，再写 UI”水平切分，以免到后期才发现契约不可用。

## 4. 工程基线

### 4.1 TypeScript

启用：

- `strict`
- `noUncheckedIndexedAccess`
- `exactOptionalPropertyTypes`
- `useUnknownInCatchVariables`
- `noImplicitOverride`
- `verbatimModuleSyntax`

约束：

- runtime/env/request 不使用 `any` 或 double cast。
- 输入边界使用 schema parse，内部使用已解析 domain type。
- error 是 discriminated union/domain error，不用字符串匹配控制流程。
- browser/server entry 的 DOM/Node/Worker 类型分离，避免错误全局类型掩盖兼容问题。

### 4.2 Code style

- ESLint + typescript-eslint + svelte rules + no-floating-promises。
- Prettier + Svelte plugin；生成文件单独标记。
- import boundary lint 阻止 package 深路径和 domain 反向依赖。
- 注释解释约束/原因，不复述代码。
- 所有 public API、event、config 和 error code 有文档/测试。

### 4.3 Git/变更

- trunk-based，短分支，必须 PR review。
- Conventional Commits 可用于 Changesets/changelog，但不强制为复杂变更牺牲可读性。
- schema/API/event/provider config 变更需要对应 owner review。
- 不允许把 generated OpenAPI、migration 或 lockfile 的无关噪声混入功能 PR。
- production hotfix 也补回归测试、incident note 和必要 ADR。

## 5. 测试策略

| 层 | 工具/环境 | 覆盖目标 |
| --- | --- | --- |
| Domain unit | Vitest | 状态机、policy、recipient、cursor、crypto wrapper |
| Property | fast-check 或等效 | 评论树、幂等、投票计数、排序游标、导入映射 |
| Repository integration | Workers Vitest + local D1/R2 | schema、索引、batch、site isolation、对象流程 |
| Provider contract | sandbox/fake server | schema、timeout、retry/error classification、redaction |
| API contract | local Worker + generated client | OpenAPI 正反例、headers、CORS、auth、errors |
| Component | Vitest/browser + Svelte tests | SDK/store、embed、admin components、a11y |
| E2E | Playwright | vanilla/framework SSR、admin、popup、upload、moderation、notification sink |
| Visual | Playwright screenshots | viewport、theme、long content、thread depth、loading/error |
| Load | k6 或 Workers-compatible runner | 读写/热点/Queue/对象场景与成本 |
| Security | SAST/dependency/secret + targeted tests | XSS、IDOR、CSRF/CORS、OAuth、SSRF、upload、prompt injection |
| Abuse/T&S | property + adversarial corpus + fault/load | Unicode 规避、report brigading、moderator abuse、site probation、fan-out/DoW、kill switch |
| Privacy | integration + restore exercise | data inventory、DSR、retention、provider deletion、backup suppression replay、audit digest |
| Supply chain | clean build + scanner + attestation | frozen lockfile、install scripts、SBOM、provenance、npm identity、SRI/checksum |
| Migration/restore | staging automation | expand/backfill/rollback code、export/import、新库恢复 |

覆盖率是信号，不作为唯一目标。domain/contracts 设高分支覆盖门槛；provider/Worker 以关键失败路径和真实 integration 为主。

## 6. CI Pipeline

### Pull request

1. dependency/license/secret/SAST scan，生成或验证 SBOM；lockfile/install script diff 人工可见。
2. format/lint/package boundary。
3. TypeScript/Svelte typecheck。
4. unit/property/component。
5. Worker D1/R2/Queue integration。
6. OpenAPI generate/lint/breaking diff。
7. build all packages/apps、package exports test。
8. bundle size budget。
9. selected Playwright e2e + axe。
10. migration dry-run from last released schema。
11. tenant/cache/auth/MFA/privacy/security test registry 检查：新 route/table/job/provider 不得遗漏。
12. npm pack/Worker artifact/source map secret scan 与 provenance smoke。

### Main/nightly

- 全浏览器/框架矩阵。
- provider sandbox contracts。
- large fixture/migration/export-import。
- load smoke 和 query plan regression。
- dependency compatibility canary。
- staging drift/backup freshness 检查。
- XSS/KaTeX/URL/image/import fuzz corpus、multi-origin cache synthetic 和 usage/fan-out cost regression。
- retention/DSR deletion exception、audit digest 连续性、MFA coverage 与 security exception expiry。

### Release candidate

- 完整 e2e/visual/a11y/security/load。
- production-like staging migration 和 restore。
- Queue/DLQ/provider fault injection。
- 独立 pentest、SSRF/DNS rebinding、恶意租户 campaign、moderator/report abuse 与 incident tabletop。
- backup decrypt + 删除前快照恢复 + deletion/suppression replay + notification reconcile。
- SBOM/provenance/npm trusted publishing/SRI 和同一 checksum artifact promotion。
- SDK npm pack/install in clean examples。
- gradual deployment/rollback rehearsal。

## 7. Definition of Ready

工作项进入开发前：

- 有需求 ID、用户结果和明确不做内容。
- contract/schema 草案可 review。
- 权限、站点 scope、PII/secret 分类已回答。
- sync/async、idempotency、失败和重试语义已回答。
- public/private cache 分类、授权数据源、usage/fan-out upper bound 和 kill switch 已回答。
- 新字段/provider/log/export 已声明 classification、purpose、retention、region、DSR 和 subprocessor。
- 可观测字段和验收测试已列出。
- 外部依赖版本/账号/sandbox 可用；不确定则先建 spike。
- migration/compatibility 影响已评估。

## 8. Definition of Done

功能完成必须同时满足：

- 实现、类型、schema 和文档一致。
- 正常、边界、权限、失败、重试/重复测试通过。
- 没有跨站泄漏、secret/PII 日志或无界 payload。
- public body 不含 viewer/pending，所有 credential/consistency 读取 no-store；cross-origin cache matrix 有证据。
- 对昂贵调用、上传和 fan-out 有 reservation、hard cap、降级和 kill switch；Rate Limit binding 不被当作精确预算。
- query plan/rows 和 bundle/CPU 未超过预算。
- metric/log/error code 可用于排障。
- migration 可从上一发布版升级；必要时有 backfill/flag。
- UI 完成键盘、读屏、响应式、loading/empty/error/permission 状态。
- provider 有 timeout、AbortSignal、error classification、health test。
- 用户可变 URL 经过统一 egress；DNS rebinding 无法安全控制时功能保持 disabled。
- PII/secret 字段进入 processing inventory；DSR/retention/deletion/restore 和 audit 行为有测试。
- 高风险变更有 threat/control/test 映射，SBOM/provenance 和 artifact checksum 可验证。
- release note/Changeset/compatibility note 完成。
- 对应需求验收项在 milestone checklist 标记并有证据链接。

## 9. Review 所有权

| 变更 | 必需 review |
| --- | --- |
| Control/data schema、migration、shard | Platform + domain owner |
| Better Auth、token、crypto、CORS/CSRF | Security owner + platform |
| Public/private cache、Cache Rule/CDN | Security + platform + SDK |
| Public API/event breaking risk | API + SDK owner |
| Moderation policy/provider | Security/moderation + product |
| Report/appeal/site trust/restricted content | Trust & Safety + security/privacy + product |
| Notification provider/template | Jobs owner + security/privacy |
| SDK public API/CSS parts | SDK owner + framework adapter owner |
| Admin destructive workflow | Admin owner + domain/security |
| Production config/runbook | Platform/SRE + feature owner |
| DSR/retention/subprocessor/region | Privacy/legal owner + platform |
| CI/npm/SBOM/provenance | Release/security owner + package owner |

小团队可一人承担多个角色，但高风险 PR 不应由作者单独批准。

## 10. 需求跟踪

维护一个机器可读/看板映射：

```text
requirementId -> epic -> implementation PR -> tests -> milestone evidence
```

每个 milestone review 输出：

- 完成的需求 ID。
- 延后/变更及原因。
- 未关闭 P0/P1 defects。
- SLO/性能/安全证据。
- 下阶段风险与决策。

`.agents` 文档与实现 PR 同步更新，不能在发布前集中补写。

## 11. 风险登记

| 风险 | 概率/影响 | 触发信号 | 缓解 |
| --- | --- | --- | --- |
| D1 单 shard 写热点/容量 | 中/高 | 热站点占比、写延迟、容量增长 | control/data 分层、ShardRouter、新站分配、迁移 runbook |
| Better Auth Worker/D1 兼容变化 | 中/高 | schema diff、CPU/session 回归 | SP-01/02、锁版本、contract suite、隔离 auth adapter |
| 跨站登录受浏览器限制 | 中/高 | Safari/Firefox popup/session 失败 | 不依赖第三方 Cookie、PKCE code bridge、真实浏览器矩阵 |
| SDK SSR/hydration 不稳定 | 中/高 | mismatch、重复请求、custom element upgrade 问题 | SP-07、static fallback、shared render model |
| SMTP 在 Worker 不兼容 | 中/中 | TCP/TLS/auth/provider 差异 | SP-08、beta 标记、Resend/CF Email fallback |
| Cloudflare Email 可用性/语义变化 | 中/中 | account/binding/quota、event schema、preview/suppression 行为变化 | SP-09、restricted binding、accepted/outcome分离、account隔离、preview drift、多provider且不做唯一依赖 |
| 外部 AI 延迟/成本/误杀 | 高/高 | budget、p95、appeal、precision 变化 | async/pending、预算、熔断、标注评估、人审 |
| Queue/provider 未知结果导致重复 | 中/高 | 重复投诉、unknown delivery、乱序 lifecycle event | DB dedupe/lease、可用时provider idempotency、accepted/outcome对账、unknown不自动fallback、fault tests；不承诺端到端exactly-once |
| Stored XSS/宿主页面影响 | 中/高 | sanitizer/CSP regression | AST allowlist、security corpus、独立 asset domain |
| Public cache 泄漏 viewer/pending | 中/高 | actor/origin 顺序命中、ACAO/ETag 混淆 | bootstrap/overlay 拆分、Origin 先验、body-only cache、SEC-CACHE 矩阵 |
| 管理员密码/MFA 恢复接管 | 中/高 | 登录/MFA reset/角色/导出异常 | 强制 TOTP、5 分钟 fresh、即时 revoke、双人 break-glass |
| SSRF/DNS rebinding | 中/高 | egress deny/redirect、异常目的地 | 固定 provider、typed broker；不能约束实际目标则禁 custom URL |
| 恶意租户垃圾/钓鱼 | 高/高（托管） | complaint/bounce、volume 阶跃、跨站相似 | domain 验证、probation、hard cap、suspension/outbound kill switch |
| Denial-of-wallet/fan-out | 高/高 | cost/accepted comment、Queue/delivery 放大 | 持久 reservation、recipient cap、provider/site/global budget 和 circuit |
| Doxxing/举报/审核员滥用 | 中/高 | time-to-safety、brigading、appeal overturn | report/appeal、敏感隔离、双人高风险动作、异常检测 |
| 删除数据恢复后复活 | 中/高 | restore suppression mismatch | 独立 deletion ledger、maintenance restore、开放前 verification |
| SDK/npm 供应链 compromise | 中/高 | provenance/npm owner/artifact checksum 异常 | frozen lock、SBOM、OIDC 发布、SRI、同一 artifact 晋级 |
| 多框架维护负担 | 高/中 | adapter behavior drift | thin adapters、shared suite、明确支持矩阵 |
| Artalk import 数据差异 | 中/中 | thread/status/时间丢失 | 真实 fixture、dry-run、ID map、checksum、分批恢复 |
| 范围过大延误 1.0 | 高/高 | milestone 连续滑动、P0 defect 积压 | vertical slices、MVP freeze、scope cut rule、2 周 buffer |

风险每周更新 owner、状态和下一个动作；不是静态文档。

## 12. 安全与隐私流程

- M0 建立并确认 [14-security-threat-model.md](./14-security-threat-model.md)、secret inventory、processing inventory 和 threat -> test traceability。
- 每个涉及用户输入/身份/provider 的 epic 做轻量 threat review。
- MVP 前进行跨租户/cache、XSS、auth/MFA/OAuth、upload/egress、abuse budget、Queue 重放、DSR restore 评审。
- RC 前外部或独立人员做完整安全 review/pentest，范围和门禁见 [17-security-verification-plan.md](./17-security-verification-plan.md)。
- 建立 vulnerability disclosure、依赖响应和 secret rotation runbook。
- 数据保留、导出、删除和第三方 AI 数据传输由产品/隐私 owner 签字确认。
- 每季度轮换演练：cross-tenant cache、signing key/恶意 SDK、malicious tenant outbound、doxxing/威胁、admin lockout/backup key。
- Critical/high finding 阻塞发布且不能文档例外；medium 例外必须有补偿控制、owner 和最多一个里程碑 expiry。

## 13. 文档计划

实现期间同步产出：

- Deployment guide：Cloudflare 资源、域名、secrets、migrations。
- Quick starts：vanilla、React、Vue、Svelte/SvelteKit。
- SDK/API reference：生成内容 + 人工概念说明。
- Theming/headless guide。
- Moderation/provider guide。
- Notification/email deliverability guide。
- Import/export/Artalk migration guide。
- Operations/runbooks/security/privacy guide。
- Version/compatibility/deprecation policy。

示例代码进入 CI，避免文档可复制代码长期失效。

## 14. 产品决策清单

以下在 M0/M1 内冻结，默认值已给出，未决不阻塞技术 spike：

| 决策 | 默认建议 | 最晚时间 |
| --- | --- | --- |
| 许可证/开源范围 | core + SDK 开源，部署/商用政策另定 | M0 Week 1 |
| 官方域名/子域布局 | `api/admin/assets/docs` 同一 registrable domain | M0 Week 1 |
| 首批 social providers | GitHub + Google | M0 Week 2 |
| 默认 guest 字段 | name/email 必填，website 可选 | M1 Week 1 |
| 图片大小/站点配额 | 10 MiB/图，8 图/评论；站点额度可配置 | M1 Week 2 |
| 默认 retention | 采用数据文档建议值 | M2 Week 1 |
| 官方托管或仅自托管 | 默认同时设计并按托管威胁模型实现 | M0 Week 1 |
| 未成年人/医疗金融等高敏感社区 | 默认不主动支持；进入范围前专项评审 | M0 Week 1 |
| 首批数据驻留/监管地区 | 由 deployment privacy profile 冻结 | M0 Week 1 |
| 管理员 MFA/recovery | 全 privileged TOTP + 双人 break-glass | M0 Week 2 |
| 自定义 egress/Bark endpoint | spike 未通过则固定 host/disabled | M0 Week 2 |
| 推荐 email provider | Resend；Cloudflare Email 仅在 SP-09 的account/binding/event/suppression/preview门禁通过后同级推荐 | M2 Week 1 |
| 首批 importer | Artalk + 标准 JSONL，其他按需求排序 | M3 结束 |

## 15. 范围控制

不可裁剪：

- tenant isolation、auth no-signup、XSS/secret/PII 防护。
- public/private cache 隔离、管理员 TOTP/fresh/recovery、SSRF/egress fail-closed。
- abuse hard budget/fan-out、举报/申诉最小流程、恶意租户暂停和 kill switch（托管模式）。
- idempotency/outbox/Queue duplicate handling。
- migrations、DSR/deletion、backup suppression restore、audit/security observability、事件响应、回滚。
- frozen lockfile、SBOM/provenance 和发布身份保护。
- 核心 SDK SSR-safe import 和可访问性。

延期顺序：

1. P2（实时、更多 provider、高级分析）。
2. 非必要视觉增强和额外 importer。
3. 额外社交 provider（保留 GitHub/Google）。
4. 额外 email provider 的 GA 标签可降为 beta，但接口和至少两条可靠路径必须存在。

任何 P1 对标能力未完成时，版本应发布为 0.9/pilot，而不是把未完成项从 1.0 定义中静默删除。
