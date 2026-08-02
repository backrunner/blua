# Artalk 功能对标与范围矩阵

## 1. 对标原则

Artalk 是功能基线，不是实现兼容目标。Blua 对齐用户结果，但允许采用不同交互、API、数据库和部署方式。矩阵基于 Artalk 官方文档在 2026-08-01 可见的功能列表和专题页面整理。

状态含义：

- **MVP**：受控试用前完成。
- **1.0**：正式版前完成。
- **P2**：正式版后增强。
- **差异**：Blua 有意采用不同方案。

## 2. 功能矩阵

| Artalk 能力 | Blua 设计 | 阶段 | 验收重点 |
| --- | --- | --- | --- |
| 嵌入式评论 | Web Component + headless SDK | MVP | 任意 HTML 页面可接入，宿主样式不被污染 |
| 侧边栏/控制中心 | 独立 SvelteKit 管理端 | MVP | 站点、页面、评论和待审可集中操作 |
| 社交登录 | Better Auth provider + popup/PKCE token bridge | 1.0 | 任意第三方站点不依赖第三方 Cookie |
| 邮箱密码登录 | 仅预创建账号可登录 | MVP | `disableSignUp: true`，无公开注册入口 |
| 邮件通知 | Resend/SMTP/Cloudflare Email Service adapters | MVP/1.0 | MVP 至少一项 provider；1.0 三项均通过契约测试 |
| 多元推送 | Discord、Telegram、Bark provider | 1.0 | 重试幂等、目标测试、失败诊断 |
| 站内通知 | D1 notification inbox | 1.0 | 未读数、已读、偏好、回复/提及 |
| 验证码 | Turnstile managed/non-interactive | MVP | 后端 Siteverify、hostname/action 校验、风险触发 |
| 评论审核 | 规则 + 第三方 + LLM pipeline | MVP/1.0 | MVP 规则与待审；1.0 provider 编排和反馈闭环 |
| Akismet/云内容安全 | 统一 `ModerationProvider` 适配 | 1.0 | 超时、错误、score/reason 标准化 |
| 关键词词库 | Unicode 规范化 + 词表版本 | MVP | block/pending/replace 策略可审计 |
| 图片上传 | R2 私有桶 + Asset Worker | MVP | magic bytes、配额、孤儿清理、不可变 URL |
| 自定义图床 | `AssetProvider` 扩展点 | P2 | 编译期 provider，不执行租户任意代码 |
| Markdown | 服务端统一渲染和清洗 | MVP | GFM 子集、协议白名单、renderer version |
| 表情包/OwO | 可配置表情 manifest | 1.0 | 懒加载、无脚本 URL、可禁用 |
| 多站点 | 站点租户 + RBAC + data shard | MVP | 所有数据和 R2 key 均站点隔离 |
| 多管理员/徽章 | Membership RBAC + badge | MVP/1.0 | owner/admin/moderator/analyst；展示徽章 |
| 页面管理 | 页面列表、合并、锁定、归档 | MVP/1.0 | 不丢线程，操作可审计 |
| 浏览量统计 | 去重窗口内的 page view event/counter | 1.0 | 明确去重与隐私语义，不宣称唯一用户 |
| 嵌套评论 | 任意父子关系，展示深度可配 | MVP | root 分页、回复批量取回、tombstone 保持结构 |
| 评论投票 | actor-scoped vote + 聚合计数 | 1.0 | 唯一约束、撤销、并发计数正确 |
| 页面投票 | page vote + 聚合计数 | 1.0 | 与评论投票复用 actor/policy |
| 评论排序 | 最新、最早、热度 | MVP/1.0 | keyset cursor 稳定，置顶语义明确 |
| 评论搜索 | D1 FTS5 管理搜索 | 1.0 | 站点 scope、snippet 安全、索引同步 |
| 评论置顶 | page/site scope pin rank | 1.0 | 多条置顶排序稳定，过期可选 |
| 仅看作者 | page author identity/filter | 1.0 | 页面作者映射明确，访客不能伪造 |
| 评论跳转 | 稳定 anchor + 定位 API | MVP | 跨分页定位并加载祖先线程 |
| 草稿自动保存 | 宿主 origin 下的 local/session storage | MVP | 按 site/page/identity 隔离，可清除和过期 |
| IP 属地 | 边缘元数据推导的粗粒度区域 | 1.0 | 默认不显示精确 IP，可按隐私策略关闭 |
| 数据迁移 | 版本化 JSONL + Artalk importer | 1.0 | dry-run、旧 ID 映射、可恢复、校验和 |
| 数据备份 | D1 Time Travel + 导出到 R2 | MVP | 定期恢复演练，而非只验证导出成功 |
| 图片灯箱 | 可选动态模块 | 1.0 | 键盘/读屏、焦点管理、不阻塞初始包 |
| 图片懒加载 | 原生 loading/decoding + observer fallback | 1.0 | 布局尺寸稳定，避免 CLS |
| LaTeX | 可选 KaTeX 动态模块 | 1.0 | `trust: false`，错误表达式不破坏列表 |
| 夜间模式 | `color-scheme` + token themes | MVP/1.0 | auto/light/dark，宿主可完整覆盖 |
| 多语言 | message catalog + lazy locale | 1.0 | 至少简中、英文；日期格式使用 Intl |
| 前端插件 | SDK hooks、events、headless renderer | 1.0 | 生命周期稳定、类型化、可取消操作明确 |
| 后端扩展 | provider ports + outbound webhook | 1.0/P2 | 编译期注册和配置 schema；自定义 URL 需 egress/DNS rebinding 验证，不上传执行代码 |
| OpenAPI | OpenAPI 3.1 作为公开契约 | MVP | CI 检测 breaking change，SDK contract test |
| 命令行 | `blua` 运维/导入/管理员 CLI | 1.0 | 非交互模式、明确 exit code、dry-run |
| 一键升级 | Cloudflare 版本发布 + migration runbook | 差异 | 不做应用内自更新；使用可回滚部署 |

## 3. Blua 额外能力

| 能力 | 阶段 | 价值 |
| --- | --- | --- |
| Headless SDK | MVP | 可完全自定义标记、样式和状态管理 |
| React/Vue/Svelte 官方包 | 1.0 | 不要求框架用户手工桥接 Custom Element |
| SSR 首屏与 hydration | 1.0 | SEO、无 JavaScript可读、降低首屏请求 |
| 跨站社交登录 token bridge | 1.0 | 规避第三方 Cookie 和 Safari ITP 限制 |
| Transactional outbox | MVP | D1 写入与异步副作用之间可恢复 |
| 多 provider 审核编排 | 1.0 | 规则、传统服务和 LLM 可组合并可降级 |
| 审核预算与反馈闭环 | 1.0 | 控制 AI 成本并持续校准误杀/漏放 |
| 控制面/数据面可分片 | MVP 基线 | 在 D1 单库上限前平滑横向扩展 |
| 站点级导出 manifest | 1.0 | 评论、附件与引用关系可验证迁移 |
| Public/private cache contract | MVP | viewer/pending 与公共 bootstrap 分离，避免跨访客/跨站泄漏 |
| 强制管理员 TOTP/step-up | MVP | 密码、恢复和敏感管理动作采用更高 assurance |
| 举报、申诉与站点 trust | MVP/1.0 | 处理骚扰、doxxing、恶意租户和审核员滥用，不只识别机器 spam |
| 持久用量与 fan-out budget | MVP | 多 POP 绕过粗限流时仍限制 AI、R2、Queue、邮件成本 |
| DSR/恢复 suppression | MVP/1.0 | 删除数据在备份恢复后不会重新公开或触发通知 |
| SBOM/provenance/SRI | 1.0 | SDK/Worker 供应链产物可验证 |

## 4. 有意差异

### 4.1 验证码范围

Artalk 支持多种验证码。Blua 1.0 只内建 Turnstile，因为目标平台是 Cloudflare，减少前端重量和秘密管理面。`ChallengeProvider` 保留扩展接口，但 reCAPTCHA/hCaptcha 不属于 1.0 验收项。

### 4.2 更新方式

Blua 不提供运行中服务自更新。升级通过锁定依赖、数据库迁移、Workers 版本发布、渐进流量和回滚完成。该方式更适合不可变 Serverless 部署，也更容易审计。

### 4.3 后端插件

Blua 不允许租户上传任意 JavaScript 到共享 Worker。服务端扩展是构建时注册的 provider 或受约束的 HTTPS webhook，避免破坏租户隔离和 Worker 资源上限。

### 4.4 正文与 R2

R2 用于附件、头像、导入导出和归档对象；评论正文保存在 D1。这样可以原子地完成评论/审核/outbox 写入，并在列表和搜索中避免每条评论再读取一个 R2 对象。

## 5. 对标验收方法

1. 为矩阵每一项建立独立 e2e 或 contract test ID。
2. 在 `examples/` 中保留 vanilla、React SSR、Vue SSR、SvelteKit 四条接入路径。
3. 用同一数据集验证列表、线程、排序、投票、审核和迁移。
4. 发布候选版逐项记录：完成、明确降级、已知限制、未完成。
5. 不使用“API 已存在”代替产品验收；必须验证用户可完成完整工作流。

## 6. Artalk 参考入口

- 功能总览：<https://artalk.js.org/zh/guide/intro.html>
- 前端配置：<https://artalk.js.org/zh/guide/frontend/config.html>
- 社交登录：<https://artalk.js.org/zh/guide/frontend/auth.html>
- 评论审核：<https://artalk.js.org/zh/guide/backend/moderator.html>
- 多元推送：<https://artalk.js.org/zh/guide/backend/admin_notify.html>
- 数据迁移：<https://artalk.js.org/zh/guide/transfer.html>
