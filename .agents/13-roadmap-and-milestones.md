# 实现路线图与里程碑

## 1. 时间假设

- 开始日期：2026-08-03。
- 团队：4 名工程师 + 兼职设计/QA。
- 目标：2026-09-25 MVP code complete，2026-12-04 1.0 RC，2026-12-18 1.0 GA。
- 日期是初始计划基线；每两周根据证据滚动修订。范围定义以需求优先级和退出条件为准。
- 日期成立的前提是 M0 起有兼职独立安全、Trust & Safety/隐私 owner和RC pentest资源；安全门禁未通过时顺延，不以删减控制维持日期。

## 2. 总览

| 里程碑 | 日期 | 结果 |
| --- | --- | --- |
| M0 Foundation & Spikes | 08-03 至 08-14 | 技术风险关闭，仓库/Cloudflare/CI 可用 |
| M1 Comment Vertical Slice | 08-17 至 09-04 | 多站点访客评论端到端可运行 |
| M2 Safe MVP | 09-07 至 09-25 | 管理、Turnstile、审核、邮件、恢复达到 pilot 标准 |
| Pilot/Buffer | 09-28 至 10-02 | 真实受控站点验证并修复 MVP |
| M3 Identity, SDK & Notifications | 10-05 至 10-23 | 社交登录、框架 SSR、多渠道通知完成 |
| M4 Artalk Parity | 10-26 至 11-20 | 1.0 对标功能、迁移和高级审核完成 |
| M5 Release Candidate | 11-23 至 12-04 | 性能、安全、可访问性、运维和文档收敛 |
| M6 GA Observation | 12-07 至 12-18 | RC 观察、最终修复、1.0 GA |

## 3. M0 Foundation & Spikes

### 目标

在大规模实现前证实最危险的运行时和浏览器假设，并建立可持续交付基线。

### 交付

- 初始化 Git、pnpm workspace、Turborepo、Changesets、strict TS、lint/format。
- 建立 apps/packages 骨架和 dependency boundary。
- staging API/admin/jobs/assets Workers 与 control/data D1、R2、Queues。
- Wrangler generated types、local fixtures、最小 observability。
- OpenAPI/Zod/Hono 最小 vertical endpoint。
- 执行 SP-01 至 SP-09、SP-12 至 SP-17 的最小验证；SP-10/11 可在 M1 延续。
- ADR 更新：Better Auth、D1 Sessions/batch、R2 upload、Lit/DSD、SMTP/CF Email。
- CI 可运行 unit、Worker integration、build、OpenAPI、bundle smoke。
- 冻结官方托管/高敏感社区/数据驻留假设、deployment privacy profile、processing/secret inventory和subprocessor registry初版。
- 建立 threat -> requirement -> test registry、SBOM/provenance和security exception机制。

### 退出条件

- [ ] Better Auth password login 可用，公开 password sign-up 被真实 endpoint test 拒绝。
- [ ] 所有 privileged 账号TOTP、5分钟级fresh、即时revoke、backup code保护和双人break-glass原型通过。
- [ ] 首位 owner 有不直写 password hash 的可审计创建路径。
- [ ] Comment + outbox atomic batch 故障注入通过。
- [ ] D1 session bookmark 写后读在 staging 验证。
- [ ] R2 流式上传内存有界。
- [ ] 图片 quarantine/decoder/pixel/frame/EXIF策略有go/restrict/no-go结论，主动格式默认拒绝。
- [ ] 两个 origin 的 popup prototype 不使用第三方 Cookie。
- [ ] Public bootstrap/private viewer在真实custom domain热cache无viewer/pending/ACAO泄漏；credential读取no-store。
- [ ] OAuth exact redirect/issuer和JWT alg/aud/iss/kid/rotation/replay negative suite通过。
- [ ] SSRF redirect/DNS rebinding spike通过；否则custom endpoint/remote media默认disabled并写入feature contract。
- [ ] 多POP绕过edge限流时，AI/outbound/R2 usage reservation和fan-out hard cap仍有效。
- [ ] 从删除前备份恢复后先应用deletion/suppression且不重发，audit checkpoint篡改可检测。
- [ ] DSD/static fallback 在至少一个 SSR 示例无 hydration error。
- [ ] SMTP 给出 go/beta/fallback；Cloudflare Email 的 restricted binding、单recipient、全错误映射、accepted/outcome event、account suppression隔离、preview关闭和PII redaction给出 go/beta/fallback 结论。
- [ ] production 风险没有“以后再看”的未知 blocker。

## 4. M1 Comment Vertical Slice

### 目标

交付一个可嵌入真实页面的最小完整评论系统，而不是孤立 API。

### Platform/API

- Site/origin/page/shard routing。
- Public bootstrap + private viewer/author-pending overlay、body-only Cache API和版本化cache key。
- Guest session/capability。
- 评论创建、回复、编辑窗口、软删除、revision。
- root/reply keyset pagination、定位和排序。
- Markdown AST render/sanitize。
- idempotency、consistency token、outbox。
- R2 upload reservation/quarantine/inspect/transform/finalize/attach/asset serving。

### SDK

- `@blua/sdk` bootstrap/store/commands/events。
- `<blua-comments>` loading/empty/error/list/composer/reply。
- Shadow/Light 初版、tokens/parts、local draft。
- vanilla example 和无 JS static fallback。

### Quality

- tenant isolation、XSS corpus、comment tree property tests。
- BFLA/mass assignment、cache Origin/credential/ETag/304、KaTeX complexity和upload polyglot/像素/metadata corpus。
- 100 万评论 fixture 的首页/分页 query plan 与基准。
- cross-origin CORS、重复 request、R2 orphan e2e。

### 退出条件

- [ ] 两个站点同名 pageKey/comment ID 猜测均无数据泄漏。
- [ ] 访客可创建、回复、刷新后编辑、删除自己的评论。
- [ ] pending/published/tombstone 在 SDK 正确显示。
- [ ] 匿名首屏一次 public bootstrap，无 replies N+1；已有身份的 private overlay 与之并发。
- [ ] Public/private cache matrix 证明身份、capability 和 pending 不进入 shared cache。
- [ ] stored XSS/危险 URL 测试全部通过。
- [ ] D1 写成功、Queue send 失败后 outbox 可恢复派发。
- [ ] embed 初始 bundle 未超过阶段预算 50 KiB gzip，并有下降计划到 45 KiB。

## 5. M2 Safe MVP

### 目标

达到受控生产 pilot 所需的管理、安全、审核、通知和恢复能力。

### Admin/Auth

- SvelteKit login、same-origin API proxy、session/RBAC。
- 强制TOTP enrollment/step-up、fresh session、revoke、MFA recovery和break-glass管理流程。
- Site switch、comments、moderation、pages、settings、origins。
- 批量审核、comment context、audit log 初版。
- Report/appeal/enforcement初版、restricted evidence遮盖、敏感访问audit和高风险双人动作。
- owner/admin/moderator/analyst 权限负向测试。

### Moderation

- Turnstile adaptive challenge + server Siteverify。
- rate/velocity、duplicate、links、keyword、honeypot/time-to-submit。
- publish/pending/reject/spam state machine 和 policy version。
- Unicode confusable/零宽/bidi/语言/URL风险视图，展示原文保持不变。
- provider interface + custom HTTP 或 Akismet 至少一项 sandbox。
- usage reservation、AI/R2/search/import/recipient/channel/Queue hard caps和deployment/provider/site kill switch。

### Notifications/Operations

- planner、delivery、inbox data model。
- domain verification、site `unverified/probation/active/restricted/suspended`和outbound budget/suppression。
- 至少一个生产可用 email provider + sink provider。
- Queue retry/DLQ/admin diagnostics。
- outbox/scheduled cleanup/retention。
- D1 Time Travel readiness、独立导出、staging restore rehearsal。
- processing inventory、DSR/deletion steps、deletion/suppression ledger、audit签名checkpoint/Bucket Lock和incident等级/runbook。
- SLO dashboard、alerts、核心 runbooks。

### 退出条件（MVP Gate）

- [ ] 所有 P0 需求完成且有 evidence。
- [ ] 管理员无注册入口，last owner 和 RBAC 约束有效。
- [ ] 所有管理角色MFA覆盖100%，敏感操作fresh/第二审批和全owner锁死恢复通过。
- [ ] Turnstile missing/expired/replay/hostname/action/failure 测试通过。
- [ ] Queue 重复不重复创建/并发发送逻辑邮件；provider unknown先对账且不自动fallback，Cloudflare lifecycle event重复/乱序/deferred不导致新发送。
- [ ] provider 故障不会阻塞/丢失评论，pending/重试行为清晰。
- [ ] 多POP/guest/site成本攻击不突破hard budget；max mention/recipient/channel和重复Queue不形成通知风暴。
- [ ] Report brigading不自动删除；doxxing/可信威胁可按目标SLA遮蔽并由受限角色处理/申诉。
- [ ] 新托管站点未验证/probation前不能真实外发或自定义egress；kill switch演练不丢评论/outbox。
- [ ] staging 从备份恢复到新资源并通过 smoke。
- [ ] 恢复先重放删除、退订、封禁和suppression，旧delivery不重发；audit digest verifier通过。
- [ ] API、admin 和 embed 有基本可观测与 runbook。
- [ ] 无开放 P0/P1 security defect；已知限制写入 pilot note。

## 6. Pilot/Buffer

### 范围

- 选择 2 至 5 个不同技术栈站点：静态、SPA、SSR。
- 导入一组非生产敏感的 Artalk 样本或站点历史评论。
- 收集首次接入时间、错误、主题覆盖、移动端、审核误判和通知送达。
- 收集challenge/误杀/申诉、report SLA、cost per accepted comment、fan-out、投诉/bounce和站点trust变化。
- 修复所有 pilot blocker，校准 rate/challenge/moderation 默认值。
- 不在 buffer 周新增大功能。

### 退出条件

- [ ] 至少 3 条接入路径连续运行 7 天。
- [ ] 无跨站/丢评论/重复通知问题。
- [ ] 无public/private cache、MFA恢复、第三方media tracking或预算绕过问题。
- [ ] 关键 SLO 在 pilot 负载下有可解释数据。
- [ ] M3/M4 scope 根据真实反馈重新确认。

## 7. M3 Identity, SDK & Notifications

### 目标

完成跨站身份、官方框架适配和用户要求的通知渠道。

### Identity

- GitHub + Google Better Auth social providers。
- popup state/PKCE/one-time code/token rotation/revoke。
- RFC 9700 exact redirect/issuer、JWT allowlist/claim/kid/rotation/replay和security event。
- site actor projection、profile、account link 基础能力。
- notification preferences。

### SDK/Frameworks

- `@blua/ssr` static + DSD 生产方案。
- React、Vue、Svelte packages。
- React SSR、Vue SSR、SvelteKit examples 共享 e2e suite。
- light/headless customization、theme preview、accessibility 深化。

### Notifications

- Resend、SMTP、Cloudflare Email 三个 provider 达到 GA 或明确 beta 状态；至少两条为生产推荐路径。
- Cloudflare Email 使用专用 lifecycle Queue 对账 accepted/delivered/bounce/complaint；production binding/preview/account suppression和identity邮件隔离有部署证据。
- Discord incoming webhook、Telegram Bot、Bark。
- 站内通知、未读和偏好。
- provider test、health、failure/DLQ admin UI。
- recipient去重/fan-out budget、site trust二次检查、投诉suppression和outbound kill switch UI。

### 退出条件

- [ ] Chrome/Firefox/Safari 跨两个 origin 登录，不依赖第三方 Cookie。
- [ ] code/token replay、错误 origin/source/state 全部拒绝。
- [ ] issuer mix-up、redirect变体、JWT `none`/算法混淆/aud/iss/kid/clock/rotation全部拒绝。
- [ ] 四个 examples SSR/hydration 无 duplicate bootstrap 和 warning。
- [ ] framework adapters 行为/类型 suite 通过。
- [ ] email/Discord/Telegram/Bark 成功、429、5xx、auth failure、replay 测试通过；Cloudflare Email error/event/account suppression/preview/redaction矩阵通过，三种 push 均完成一次真实用户回复投递。
- [ ] 初始 embed <= 45 KiB gzip。

## 8. M4 Artalk Parity

### 目标

完成 1.0 对标矩阵和高级审核/迁移能力。

### 评论体验

- 评论赞同/反对、页面投票、浏览量。
- 热度排序、置顶、仅看作者、评论定位。
- 表情 manifest、图片灯箱/懒加载、KaTeX、dark mode。
- 简中/英文 i18n，更多 locale 贡献机制。

### Admin/Data

- D1 FTS5 搜索、revision/evidence、完整批量工作流。
- 成员、provider config、notification health、audit 完整页。
- 标准 JSONL import/export、Artalk importer、object manifest/checksum。
- CLI 的 admin/import/export/diagnose 基础命令。

### Moderation

- Workers AI + OpenAI-compatible provider。
- strict/balanced/open policy、预算、熔断、超时、反馈标签。
- 标注集离线评估和默认阈值报告。
- 多语言/Unicode规避集、report/appeal完整工作流、审核员异常和site trust policy校准。

### 退出条件（Feature Complete）

- [ ] 02 对标矩阵中全部 1.0 项完成或有书面差异批准。
- [ ] 投票/计数并发 property test 无漂移。
- [ ] FTS 始终站点隔离，索引重建可恢复。
- [ ] Artalk fixture 导入保留 thread、author、time、status 和旧 ID map。
- [ ] export/import round trip checksum 通过。
- [ ] AI provider timeout/budget/prompt/schema failure 可预测，人工可 override。
- [ ] model/policy shadow/canary、precision/recall/申诉推翻/语言误差和单位成本达到书面门槛。
- [ ] report/appeal/enforcement/site trust状态机、SLA和审核员冲突/异常测试通过。
- [ ] 可选 UI 模块不进入初始 bundle。

## 9. M5 Release Candidate

### 目标

停止新增功能，集中验证生产质量和发布资料。

### 工作

- 目标数据规模 load test、热点站点、Queue backlog recovery。
- query/index/rows/CPU/payload/缓存与成本优化。
- 独立安全 review：tenant、auth、OAuth、XSS、SSRF、upload、secret、Queue、LLM。
- 完整 [17-security-verification-plan.md](./17-security-verification-plan.md)：cache/MFA/JWT、malicious tenant/DoW、privacy/audit/restore和供应链。
- WCAG 2.2 AA 自动 + 人工，visual/browser/device matrix。
- 全 migration from latest MVP/pilot、backup/restore、key rotation、rollback game day。
- SDK API/parts/events semver review、npm package clean-install/provenance。
- frozen lockfile/install script、SBOM、OIDC trusted publishing、artifact checksum、CDN SRI和恶意SDK响应演练。
- incident tabletop：跨租户cache、signing key、stored XSS、恶意租户发信、doxxing和admin/backup key锁死。
- 完整 deployment、quick starts、API/SDK、theming、moderation、notifications、migration、runbooks。
- RC 冻结和 0.9 -> 1.0 compatibility notes。

### 退出条件（RC）

- [ ] 无开放 P0；P1 缺陷有明确 owner/date 且不涉及安全/数据正确性。
- [ ] SLO/性能预算在记录的负载模型通过。
- [ ] security review 高/严重问题为 0。
- [ ] TM-001 至 TM-016全部有实现/测试/配置evidence；critical/high为0，medium例外未过期。
- [ ] accessibility 核心流程无严重问题。
- [ ] 新库恢复和代码回滚演练通过 RPO/RTO。
- [ ] DSR/retention/provider deletion、audit digest/Bucket Lock、deletion/suppression restore和不重发通知通过。
- [ ] SBOM/provenance/npm发布身份/SRI和staging同checksum晋级production可验证。
- [ ] 全部官方 examples/docs code 在 CI 运行。
- [ ] on-call/incident/runbook/发布 owner 已确认。

## 10. M6 GA Observation

### 工作

- RC 部署到扩大的受控站点集合，观察两个完整周。
- 只接收 defect、兼容、性能和文档修复；新功能进入 1.1。
- 检查 error budget、pending backlog、false positive、notification delivery、cost/site。
- 检查MFA覆盖、cache synthetic、report/time-to-safety/appeal overturn、site complaint/suspension、retention/DSR/audit/backup evidence freshness。
- 发布 1.0 npm packages、Workers deployment artifacts、migration guide 和 changelog。
- 创建 1.0 release tag，记录 dependency/runtime/config baseline。

### 退出条件（GA）

- [ ] 连续 14 天无 P0 incident 或未解释 SLO burn。
- [ ] 所有 RC blocker 关闭并有回归测试。
- [ ] production backup 新鲜且最近恢复演练有效。
- [ ] 最近backup可解密，deletion/suppression replay和audit checkpoint验证仍在有效期。
- [ ] 兼容矩阵、已知限制、deprecation 和升级文档公开。
- [ ] 1.0 artifacts 可重复构建，checksum/provenance 可验证。

## 11. 关键依赖

```text
M0 auth/cache/egress/budget/privacy/D1/R2/DSD spikes
  ├──> M1 comment vertical
  │      └──> M2 admin/moderation/MVP
  ├──> M3 social popup/framework SSR
  └──> M3 email providers

M1 data model/outbox
  ├──> M2 notification baseline
  ├──> M4 votes/search/import
  └──> M5 load/restore

M2 safe MVP and recovery evidence -> pilot -> M3/M4 default policies -> M5 RC
```

关键路径是 M0 身份/cache/egress/预算/恢复风险 -> M1 数据/评论 -> M2 安全 MVP/Trust & Safety -> pilot -> M4 数据迁移/对标 -> M5独立验证。Admin 视觉细节和额外 provider 可并行，但不能掩盖关键路径缺口。

## 12. 进度指标

每周跟踪：

- milestone burn-up：完成的需求 ID，不只看 task 数。
- P0/P1 defect 数量与平均关闭时间。
- CI 稳定性/时长/flaky tests。
- public API p95、D1 rows、bundle size、Queue age。
- security/privacy open actions。
- threat/test evidence freshness、MFA coverage、cache synthetic、usage/fan-out amplification、report/appeal SLA和site complaint/suspension。
- spike 决策剩余未知项。
- docs/examples 与实现同步率。

禁止用代码行数、提交数或 story points 作为产品进度代理。

## 13. Scope cut 与延期规则

- P0、安全、租户/公共缓存隔离、管理员MFA、abuse预算、数据正确性、DSR恢复、供应链和幂等不可为赶日期裁剪。
- M2 未达到退出条件时延长 pilot，不开始对外宣称 MVP production-ready。
- M4 P1 对标项未完成时发布 0.9，不称 1.0。
- 首先延期 P2、额外 locale/provider/importer 和非关键视觉增强。
- 任何延期同步更新需求、对标矩阵、公开 known limitations 和下一 milestone，不留隐藏 backlog。

## 14. 1.1 以后

候选方向：

- Durable Object 热点协调、实时评论/审核。
- Discord Bot DM 和更多社交/通知 provider。
- Webhook provider、事件订阅和签名回调。
- R2/Pipelines/Analytics Engine 长期分析。
- 私有站点、细粒度 reader authorization。
- 更多 importer、导出格式和托管迁移工具。
- Cloudflare Images 或外部图像处理 provider。

这些能力必须依据 1.0 使用数据和运营成本排序，不预先侵入核心模块。
