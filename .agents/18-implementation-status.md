# M0 实现状态与证据

> 状态日期：2026-08-02  
> 当前阶段：M0 Foundation & Spikes，第三个可运行增量（评论垂直切片 + UI 重设计）  
> 结论：评论垂直切片可本地端到端运行，M0 退出条件尚未满足，不可部署到生产

## 1. 本增量范围

本轮完成了两件事：

1. **UI 全面重设计**：`@blua/embed` 访客评论组件与 Admin 管理台重写为统一的"樱花粉 + 奶油"设计系统（OKLCH token、圆角 12/18px、pastel 头像色板），两端均支持 `prefers-color-scheme` 暗色模式。embed 侧 token 保持 `--blua-*` 公开契约与 `part` 定制点。
2. **评论垂直切片（M1 前置）**：按 `.agents/05`/`.agents/06` 实现真实评论读写链路 —— bootstrap、keyset 分页、guest 发帖、回复、作者编辑/删除（tombstone）、投票、幂等 + outbox 同批写入。Embed 在有 `endpoint` 时走真实 API，无 `endpoint` 时保持本地 preview 模式。

已交付（在前两增量基础上新增）：

- data shard schema 扩展：`site_actors`、`guest_sessions`、`comment_votes` 新表，`comments` +12 列（depth/reply_to_id/version/投票计数/published_at/deleted_at 等），`pages` 计数列；migration `migrations/data/0001_redundant_the_order.sql`（expand-only）。
- `@blua/contracts` 评论契约：`CommentPublic`（绝不包含 sourceMarkdown/email/IP）、`PublicBootstrapResponse`、`CreateCommentRequest/Response` 等 12 个 strict schema。
- `@blua/domain`：`renderMarkdown`（安全 markdown-lite，白名单标签、全量转义、http/https 链接白名单、`MARKDOWN_RENDERER_VERSION`）、HMAC 签名 keyset cursor 编解码、guest token 生成/哈希、tombstone 投影。
- API Worker 端点：`GET bootstrap`（弱 ETag + 304）、`GET comments`（签名 cursor，无 OFFSET）、`GET comments/{id}/replies`、`POST comments`（Idempotency-Key 幂等重放/409 冲突、honeypot 静默丢弃、guest session 自动签发、评论+计数+outbox 单 D1 batch）、`PATCH`（作者限定、15 分钟编辑窗、version 乐观锁 409）、`DELETE`（tombstone/硬删）、`PUT/DELETE vote`（actor 唯一约束、同批计数）、`/v1/sites/*` CORS（按 `site_origins` active 行回显 Origin + preflight）。
- `@blua/embed` 重写：API 模式（bootstrap 加载、乐观发帖、guestToken sessionStorage 隔离存储、编辑/删除/投票、Load more/查看更多回复、newest/oldest 排序）与 preview 模式共用渲染模型；`safeHtml` 唯一注入点为 `unsafeHTML`（SafeCommentHtml sink，服务端/domain 渲染器产物）；草稿自动保存、honeypot、骨架屏/错误重试、`blua:ready/comment-created/comment-updated/comment-deleted/voted/error` 事件。
- Admin 重设计：新 token（亮/暗）、侧边栏 pill 导航、`/components` 默认挂真实 API（Live API / Local preview 切换）、新增只读 `/comments` 页（service binding + zod 校验 + 优雅降级，验证 admin→API 数据链路）。
- 本地 seed：`pnpm db:seed:local`（迁移 + demo site `pk_demo` + active origins + shard 指派，`tooling/scripts/seed-local.sql`，幂等可重跑）。
- Turnstile 挑战：`site.challenge` 经 bootstrap 下发；POST /comments 在配置 secret 时强制 challenge，服务端 Siteverify（5s 超时、action 校验、失败 fail closed、不记录 token）；honeypot 静默丢弃先于校验，幂等重放不消耗新 token。embed 端按需动态加载 api.js（promise 缓存）、widget 未出 token 时禁用提交、提交后/失败后 reset。dev 使用 Cloudflare 官方 always-pass 测试密钥（wrangler vars），生产必须 `wrangler secret put` 真实密钥。
- 限流：data shard 新表 `rate_limit_windows`（固定窗口，migration `0002`）；发帖按 actor 10/60s + 按 IP（`cf-connecting-ip` 哈希）30/60s，投票按 actor 30/60s；超限返回 429 `rate_limited` + `retryAfter`/`Retry-After`，在评论写入前拦截。
- Embed SSR 支持：`@blua/embed` 导出 `renderBluaCommentsSsr`（静态 fallback `<ol>` + 属性/文本全转义，safeHtml 沿用 SafeCommentHtml 信任边界）与 `serializeBluaBootstrap`（转义 `<`/`>`/`&`/U+2028/2029 防 `</script>` 逃逸）；组件 connect 时读取 light DOM 内 `script[data-blua-bootstrap]` 直接 hydrate（跳过首取与骨架屏），解析失败回退网络路径。
- Admin CSP：`connect-src` 放行本地 API origin（生产用 `BLUA_API_ORIGIN` 注入）；`script-src`/`frame-src` 放行 `challenges.cloudflare.com`；`style-src` 以 `unsafe-hashes` + 两个框架 hash 放行 SvelteKit 生成的 style 属性；新增 favicon。

## 2. 可验证行为

| 范围 | 当前行为 | 证据 |
| --- | --- | --- |
| API liveness | `GET /health/live` 返回版本化健康响应 | Workers runtime test + 本地 HTTP 200 |
| D1 readiness | `GET /v1/health/storage` 并发检查 `CONTROL` 与 `DATA_00` | Workers runtime test + 本地两项 `ok` |
| HTTP contract | OpenAPI 3.1、Zod runtime schema、RFC problem response | contract/API tests + `openapi:check` |
| HTTP baseline | request ID、`no-store`、CSP、frame/referrer/content-type/permissions headers | security unit test + API runtime test |
| Queue boundary | 只接受 strict、版本化事件；未知或额外字段 retry，达到上限后由 Queue 进入 DLQ | Jobs runtime tests + Wrangler queue config |
| R2 boundary | readiness 可检查 bucket；`/a/*` 在授权协议实现前全部 fail closed | Assets runtime tests |
| Admin boundary | 只有 `API` Service Binding 和静态 `ASSETS`，无 D1/R2/Queue/secret binding | config drift check + Admin type generation |
| Admin status | SSR 获取 API storage health，校验 contract，显示 operational/degraded/unavailable | Admin tests + 本地 Service Binding 联调 |
| Embed runtime boundary | 默认入口不访问浏览器全局；只有 `@blua/embed/register` 注册 custom element | Embed SSR contract tests + TypeScript build |
| Comment slice | bootstrap/发帖/回复/编辑/删除/投票/分页全链路；发帖+outbox+幂等记录单 batch；幂等重放返回 `Idempotency-Replayed: true` | 15 项 API runtime tests + 本地 curl 链路 |
| Idempotency | 同 key 同 body → 201 重放；同 key 不同 body → 409 `idempotency_conflict` | API runtime tests + 本地 curl 复核 |
| Origin policy | 未知 Origin 的 mutation → 403 `origin_not_allowed`；CORS 只回显 active origin | API runtime tests + 本地 curl 复核 |
| Turnstile | 无 token → 403 `challenge_required`；Siteverify 失败 fail closed → `challenge_failed`；真实 widget 出 token 后经 UI 发帖 201 | API runtime tests + 本地 curl + Playwright 真实 widget 验证 |
| Rate limit | 同 actor 第 11 条评论/分钟内 → 429 `rate_limited` + `Retry-After`；投票限流同理 | API runtime tests + 本地 11 连发 curl 复核 |
| Embed SSR | 静态 fallback 无 JS 可读、tombstone 保留结构、序列化防 `</script>` 逃逸、hydrate 免首取 | embed SSR 单测 + 静态渲染截图复核 |
| Markdown 安全 | XSS corpus（script/javascript:/onclick/图片注入）渲染为安全 HTML 或纯文本 | domain renderer 单测（14 项） |
| Cursor 完整性 | 篡改/过期/错误密钥 cursor 一律拒绝（400 `cursor_invalid`） | domain cursor 单测 + API runtime tests |
| Admin comments 页 | 经 service binding 读取真实评论，contract 不符/网络失败优雅降级 | 5 项 Admin 单测 + 浏览器联调 |
| 访客 UI（真实 API） | 浏览器内发帖→刷新持久化、投票、编辑/删除入口、昵称/guestToken 复用 | Playwright-core 交互验证（本地 Chrome） |
| Build | 全部 workspace package 可构建，4 个 Worker dry-run 可打包 | `pnpm check` |

当前自动化共 90+ 项测试。它们只证明表中列出的窄行为，不能外推为完整安全、可靠性或 Artalk 对标能力。

## 3. 本地联调证据

```bash
pnpm db:seed:local        # 迁移 + demo site/origins seed
pnpm dev:api              # http://127.0.0.1:8787
pnpm dev:admin:worker     # http://127.0.0.1:5173
```

- Admin `/components` 默认 Live API 模式：embed 从 `pk_demo` 站点的 `/demo` 页 bootstrap 真实评论；Local preview 切换保留纯前端原型。
- curl 复核：发帖→幂等重放（201 + `Idempotency-Replayed: true`）→回复（depth/rootId 正确）→投票（upVotes=1, viewerVote=up）→编辑（version 1→2，safeHtml 重渲染）→bootstrap 计数一致；未知 Origin 403。
- Playwright-core + 本机 Chrome 验证：composer 发帖（3→4 条）、own comment 出现 Edit/Delete、投票计数更新、刷新后数据与昵称/guestToken 持久化；三页（`/`、`/components`、`/comments`）console 零错误。
- 截图复核：亮色/暗色、1280px/390px 均无横向溢出（390px 实测 `scrollWidth === viewport`）；相对时间默认 `en`，embed 新增 `locale` 属性。

## 4. 明确未完成

以下均不能因已有骨架而视为完成：

- Cloudflare staging account、资源 provisioning、custom domains、访问边界和真实多 POP 证据。
- Better Auth password login、禁用公开注册、owner bootstrap、TOTP、fresh session、revoke、recovery 和 break-glass；Admin 各页面仍无认证门。
- 评论审核 pipeline（pending 结构已留，但当前默认 published）、第三方/LLM moderation；Turnstile 目前为全局强制挑战（风险触发、按站点配置属于站点设置工作）。
- 持久化用量预算（跨窗口用量、邮件/R2/Queue 成本 budget）与多 POP 一致性限流；当前限流为单 shard 固定窗口，突发并允许小幅超出。
- 评论热排序、置顶、仅看作者、评论定位/跳转 anchor、页面投票、浏览量统计。
- R2 upload reservation、quarantine、内容检查、EXIF 清理和受控 serving。
- Public/private cache matrix 完整实现（bootstrap 有 ETag，viewer overlay 未建）、跨站 popup 社交登录。
- 通知 provider（邮件/Discord/Telegram/Bark）；outbox 事件目前只由 jobs-worker 消费落日志，无 fan-out。
- Embed Declarative Shadow DOM SSR、React/Vue/Svelte 适配器、KaTeX、图片灯箱、多语言 catalog（`locale` 属性已预留；静态 fallback SSR 已支持）。
- backup/restore、deletion ledger、SBOM/provenance、负载测试、独立安全评审。
- `CURSOR_SECRET` 当前为 wrangler vars 中的 dev 占位值，生产必须改为 `wrangler secret put` 的真实密钥。

完整 M0 退出条件仍以 [13-roadmap-and-milestones.md](./13-roadmap-and-milestones.md) 为准，全部保持未勾选，直到存在相应实现和环境证据。

## 5. 受控兼容例外

`packages/db/tsconfig.json` 单独启用 `skipLibCheck`，全仓基线仍为 `false`。原因是 `drizzle-orm@0.45.2` 的发布声明会加载未安装的 Gel/MySQL/SingleStore/Miniflare 可选 peer，并包含与严格声明检查不兼容的非 D1 类型；TypeScript 6.0.3 与 5.9.3 均已复现。`apps/api-worker/tsconfig.json` 因同一原因（直接依赖 drizzle-orm）采用同一例外并附注释。

该例外只跳过第三方 `.d.ts` 的二次检查，Blua DB 源码、schema 和生成声明仍以全部 strict 选项编译。升级 Drizzle 时必须先移除该覆盖运行 `@blua/db` typecheck/build；上游声明可在不安装无关数据库驱动时通过后删除例外。

共享包的产品源码与 Node/Vitest 测试使用独立 TypeScript project，防止测试环境的 DOM/Node globals 掩盖可发布源码的运行时边界。

`pnpm-workspace.yaml` 还包含两个精确 supply-chain override：将 Drizzle Kit 的传递依赖 `@esbuild-kit/core-utils>esbuild` 固定到 `0.25.12`，将 SvelteKit 的 `cookie` 固定到 `0.7.2`。原因是当前最新版上游仍解析到 GHSA-67mh-4wv8-2f99 和 GHSA-pxg6-pf52-xh8x 的受影响版本；完整门禁通过后，`pnpm audit --audit-level low` 为 0。升级 Drizzle Kit/SvelteKit 时应优先删除 override、重新安装并审计，不能让跨 major/minor 覆盖无限期存在。

`migrations/**/meta`（drizzle-kit 生成的 snapshot/journal）加入 `.prettierignore`：drizzle-kit 每次生成会覆盖格式，格式门禁不应作用于生成物。

## 6. 下一实现增量

1. Better Auth password-only 管理员原型：真实 endpoint 拒绝 sign-up、可审计 owner bootstrap、TOTP/fresh/revoke/recovery 最小闭环；Admin 页面接入证门。
2. 评论审核最小闭环：pending 队列、规则词表、Admin moderation 操作（通过/拒绝/spam），审核 evidence 写入。
3. Turnstile + 基础限流/用量预算接入评论写入路径。
4. comment + outbox 的 D1 batch 故障注入 harness 与 session bookmark/read-your-writes。
5. R2 流式 upload/quarantine spike及主动格式、像素、帧数、metadata 的 restrict/no-go 结论。
6. 建立 threat -> requirement -> test registry、secret/processing/subprocessor inventory 和 security exception 模板。
