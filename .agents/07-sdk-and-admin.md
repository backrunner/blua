# SDK、框架组件与 Svelte 管理端

## 1. SDK 目标

Blua SDK 必须同时满足三类接入者：

1. **零配置接入**：一个 script/module 和一个 `<blua-comments>` 即可运行。
2. **框架接入**：React、Vue、Svelte 获得原生 props、事件、SSR 和类型体验。
3. **完全定制**：只使用 headless client/state/actions，自行渲染全部标记和样式。

因此不能把所有能力封装在 iframe，也不能只提供不可穿透的 Shadow DOM。

## 2. 包设计

| 包 | 运行环境 | 内容 |
| --- | --- | --- |
| `@blua/sdk` | browser/server/Worker | fetch client、DTO、缓存、store、commands、events |
| `@blua/embed` | browser | Web Component、默认 UI、CSS、按需功能 |
| `@blua/ssr` | Node/Worker SSR | preload、safe serialize、server markup |
| `@blua/react` | React | component/hooks/ref、server helper |
| `@blua/vue` | Vue | component/composables、SSR glue |
| `@blua/svelte` | Svelte | component/action/store、SvelteKit helper |

每个包：

- ESM-first，`exports` 明确 browser/server/types 条件。
- `sideEffects` 只标记实际 CSS/custom-element registration entry。
- 默认 entry import 不注册全局 custom element；`@blua/embed/register` 才执行注册。
- 不把 Hono、Drizzle、Better Auth 或管理端依赖带入浏览器。
- 保留 source map、类型声明和 package provenance。

## 3. Headless SDK

### 3.1 初始化

```ts
const blua = createBlua({
  endpoint: 'https://comments.example.com',
  siteKey: 'pk_example',
  page: {
    key: '/posts/hello',
    title: 'Hello',
    canonicalUrl: 'https://blog.example.com/posts/hello',
  },
  fetch,
  initialData,
});
```

配置约束：

- server 环境必须显式提供 page key；不读取 `location`。
- browser 默认 page key 只取规范化 pathname；query/hash 是否参与由站点显式配置。
- endpoint 必须是 HTTPS（localhost 例外）。
- `fetch` 可注入，便于 SSR、测试、代理和平台 instrumentation。

### 3.2 状态模型

```ts
interface BluaState {
  phase: 'idle' | 'loading' | 'ready' | 'error';
  site: SitePublic | null;
  page: PagePublic | null;
  comments: Record<string, CommentPublic>;
  roots: string[];
  replyPages: Record<string, ReplyPageState>;
  viewer: ViewerPublic | null;
  viewerCapabilities: Record<string, boolean>;
  authorPending: Record<string, CommentPublic>;
  composer: ComposerState;
  errors: BluaError[];
}
```

- store 提供 `subscribe/getSnapshot`，适配 `useSyncExternalStore`、Vue reactive bridge 和 Svelte store。
- mutation 通过 commands，不允许外部直接改 state。
- optimistic entity 带 client ID；服务端响应后原子替换并维护 anchor。
- abort 旧 page request，防止 SPA 快速切页时旧响应覆盖新状态。
- 相同 endpoint/site/page 的并发读取去重；失败不永久缓存。
- public bootstrap 与有身份时的 private viewer overlay 使用分离 cache/store；overlay 只能覆盖当前 instance 的 action/pending view，不能写入共享 public entity cache。

### 3.2.1 Credential storage

- Access token 默认只在内存，过期后由短范围 rotating session credential 刷新；需要跨 reload 时默认使用 `sessionStorage`，不使用长期 `localStorage`。
- storage key 包含 endpoint origin + site key + host origin，切换 endpoint/site 时不复用；logout/reuse detection 清理整个 token family。
- 提供显式 storage adapter；SSR adapter 为 no-op，绝不把 token 放入 serialized initial data、URL、DOM attribute、日志或宿主 analytics。
- IndexedDB/sessionStorage 都不能抵御宿主页 XSS，因此 token 必须短期、site/origin/audience/scope 受限；“客户端加密后存储”不能作为 XSS 控制。
- SDK 不读取 Better Auth admin Cookie，也不把宿主 Cookie 透传到跨域 API。

### 3.3 Commands

- `load()`、`loadMore()`、`loadReplies(rootId)`、`locate(commentId)`
- `createComment()`、`editComment()`、`deleteComment()`
- `voteComment()`、`votePage()`
- `beginLogin()`、`logout()`、`refreshViewer()`
- `markNotificationsRead()`
- `destroy()`

command 接受 `AbortSignal`，返回 typed result；预期业务失败不通过字符串异常传递。

### 3.4 Events

```ts
type BluaEventMap = {
  ready: { pageId: string };
  'comment:before-create': Cancelable<CreateDraft>;
  'comment:created': { comment: CommentPublic; disposition: string };
  'comment:updated': { comment: CommentPublic };
  'auth:changed': { viewer: ViewerPublic };
  error: { error: BluaError; operation: string };
};
```

- 事件名称、时机、是否冒泡/可取消写入公开契约。
- Web Component 发出 `blua:*` CustomEvent，framework adapter 映射为各自回调。
- 不在事件 detail 中暴露邮箱、token、provider trace。

## 4. Web Component

### 4.1 基本用法

```html
<blua-comments
  endpoint="https://comments.example.com"
  site-key="pk_example"
  page-key="/posts/hello"
  render-root="shadow"
></blua-comments>
```

属性适合字符串/boolean 小配置；复杂配置通过 property 或 `configure()` 传入。attribute 变化只触发必要更新，切换 page 时取消旧请求并恢复初始状态。

### 4.2 Render root

| 模式 | 场景 | 定制方式 |
| --- | --- | --- |
| `shadow`（默认） | 快速接入、隔离宿主 CSS | CSS variables、`::part`、slots、theme stylesheet |
| `light` | 完全接入宿主设计系统 | `data-blua-*`/稳定 class、CSS layers、覆盖或 unstyled |
| headless | 自定义结构/行为 | `@blua/sdk` store 和 commands |

Shadow 模式不能宣称“任意内部 selector 可覆盖”；完整控制由 light/headless 模式提供。

### 4.3 样式契约

- 设计 token 使用 `--blua-color-*`、`--blua-space-*`、`--blua-font-*`、`--blua-radius-*`。
- 所有可交互/结构元素暴露稳定 `part`，例如 `composer`、`comment`、`author`、`content`、`actions`、`pagination`。
- Light DOM CSS 放入 `@layer blua.reset, blua.theme, blua.components`，宿主可声明自己的 layer 顺序。
- 默认样式只在组件根生效，不 reset `body`、通配全局或宿主元素。
- 提供 `unstyled` entry，保留语义/状态 attributes 而不加载主题。
- token 和 part 属于 semver API；内部 class 不保证稳定，除 light mode 明确公开者。

### 4.4 Slots 与 renderer hooks

提供有限、可维护的 slots：empty、loading、error、avatar fallback、composer footer。评论主体的深度定制使用 renderer hook/headless，而不是为每个文本节点创建 slot。

允许 hooks 返回 DOM node/template result，不接受未经清洗的 HTML 字符串作为评论内容替代。

## 5. SSR 与 hydration

### 5.1 约束

- 所有包在模块求值时不访问 DOM。
- SSR 只执行公开读取，不携带管理 Cookie 或 secret 到客户端。
- 默认 SSR initial data 只有 `PublicBootstrapResponse`；viewer/pending 在 hydration 后走 `private,no-store` overlay。确需用户特定 SSR 时必须由集成者同源授权并将整个页面标记 private/no-store，不能进入共享页面/CDN cache。
- bootstrap JSON 使用安全 serializer，转义 `<`、U+2028/U+2029 和 script closing sequence。
- SSR safe HTML 来自同版本服务端 renderer；不从客户端 Markdown 临时生成可索引 HTML。

### 5.2 两种模式

**Static fallback（最低兼容）**

- 服务器输出语义化评论列表和 serialized bootstrap。
- custom element 连接后接管容器并复用 initial data。
- 无 JavaScript 时评论可读，回复/分页不可交互。

**Declarative Shadow DOM（默认 SSR）**

- `@blua/ssr` 输出 `<template shadowrootmode="open">`。
- 浏览器支持时首屏直接显示 Shadow DOM；组件 hydrate 现有 shadow root。
- 不支持 DSD 的环境退化为 static fallback。

SSR markup、client renderer 和 sanitizer 必须共享 render model/版本；CI 对 server/client DOM snapshot 做等价测试。

### 5.3 Framework SSR

- React：client component 包装 custom element；server helper 预取并输出 fallback/DSD，React ref 提供 imperative API。
- Vue：组件声明 props/emits，不要求用户手工 `isCustomElement`；Nuxt/Vite 示例验证 hydration。
- Svelte：组件和 action；SvelteKit `load` helper 返回可安全序列化 initial data。
- 纯 SSR 读取可使用 integrator server credential，也可访问公开内容；服务端 mutation 必须使用独立 scoped credential。

## 6. 可访问性

- 评论列表使用 `<ol>/<li>/<article>` 等语义，嵌套视觉不破坏阅读顺序。
- 回复按钮携带目标作者和评论上下文；焦点移到 composer 后可返回触发点。
- 提交、待审、错误和新增回复通过适度 `aria-live` 通知，不朗读整个列表。
- 所有图标按钮有 accessible name 和 tooltip；投票状态使用 pressed/state 语义。
- 模态灯箱 focus trap、Escape 关闭、关闭后恢复焦点。
- 无限滚动必须同时提供可聚焦的“加载更多”控制。
- 动画遵循 `prefers-reduced-motion`，不得用动画作为唯一状态提示。
- 颜色、焦点、错误、禁用状态达到 WCAG 2.2 AA。

## 7. 性能预算

| 项目 | 预算 |
| --- | --- |
| `@blua/sdk` browser min+gzip | <= 12 KiB |
| `@blua/embed` 初始总路径 | <= 45 KiB |
| 首屏 API 请求 | 匿名 1 个 public bootstrap；已有身份时 public bootstrap + private viewer overlay 并发 |
| 可选功能 | emoji/lightbox/KaTeX/高级 preview 动态加载 |
| DOM | 默认只渲染已加载 page，超长管理列表使用虚拟化 |
| 图片 | 固定尺寸、native lazy loading、异步 decode |

CI 使用 size-limit 或等效工具阻止预算回退。bundle 报告区分 core、theme 和 optional chunks。

## 8. 浏览器与框架兼容

- Evergreen Chrome/Edge/Firefox/Safari 最近两个大版本。
- React、Vue、Svelte 支持各自主流当前 major 和一个前 major，具体矩阵在每次 release 验证。
- Custom Elements、Shadow DOM、AbortController、Intl 为基线；必要 polyfill 由集成者显式选择，不打入默认包。
- DSD 不支持时有 static fallback。
- CSP 文档列出 API、asset、Turnstile 和可选头像/社交域名，不要求 `unsafe-eval`。
- 评论 HTML 只经内部 `SafeCommentHtml` sink 注入。支持浏览器使用 Trusted Types：SDK 可接收宿主提供的 policy/factory；禁止 renderer hook 返回未清洗字符串绕过该 sink。
- 默认不从访客浏览器直连第三方头像/评论图片、favicon 或 link preview；使用 Blua 安全对象/代理或本地 fallback，避免阅读关系和 referrer 泄漏。

## 9. 管理端信息架构

```text
/login
/(app)/sites
/(app)/[site]/overview
/(app)/[site]/comments
/(app)/[site]/moderation
/(app)/[site]/pages
/(app)/[site]/members
/(app)/[site]/notifications
/(app)/[site]/integrations
/(app)/[site]/imports-exports
/(app)/[site]/audit
/(app)/[site]/reports-appeals
/(app)/[site]/privacy-requests
/(app)/[site]/security
/(app)/platform/health       # platform owner only
```

### 9.1 导航

- 顶部/侧栏提供当前站点切换，不把跨站数据混入同一默认列表。
- moderation 显示待处理数量；notification health 显示失败/DLQ 数量。
- 页面状态通过 URL 表达：query、status、sort、cursor anchor、selected comment。
- 返回列表时恢复筛选、滚动和选中项。

### 9.2 评论审核工作区

桌面布局：筛选栏 + 密集列表 + 详情/上下文面板；窄屏变为列表与详情两页。不得用层层嵌套 card 消耗空间。

必须支持：

- 状态/页面/作者/日期/risk reason/provider 筛选。
- 搜索正文和作者；结果高亮使用安全文本。
- 单项和批量通过、pending、spam、reject、delete、restore、pin。
- 查看父评论、线程上下文、revision、审核 evidence、关联附件。
- 处理 report/appeal、链接去活、public hide、actor restriction 和 site escalation；restricted evidence 默认遮盖且不自动下载。
- 快捷键只作为加速手段，所有动作都有可发现控制和撤销/确认策略。
- destructive bulk action 显示精确数量和 scope；后台 job 可观察进度。
- 敏感内容查看、批量删除/恢复、完整导出和站点 suspension 显示 reason/fresh MFA/第二审批状态，不允许用隐藏按钮代替服务端 gate。

### 9.3 站点配置

配置按功能分区：General、Origins、Comments、Appearance、Identity、Moderation、Uploads、Notifications、Integrations。

- 使用 typed form，不默认暴露原始 JSON。
- secret 字段只显示“已配置/未配置/最后测试”，永不回显原值。
- 保存带 expected config version；冲突显示差异而不是覆盖。
- 提供 preview sandbox，加载真实 embed 组件和当前未保存 theme token。
- 修改高风险配置（origin、OAuth、provider secret、删除）要求 fresh session 和审计原因。
- 托管模式显示 domain verification、probation/active/restricted/suspended、usage/fan-out hard cap 和 kill switch；站点管理员不能编辑部署级不可覆盖上限。

### 9.4 Admin security shell

- 所有 privileged 账号完成 TOTP 后才能进入 `(app)`；login 后未 enrollment 的 session 只允许 2FA setup/recovery 流程。
- 角色、Origin、secret、MFA、导出、删除、suspension 和敏感批量操作要求目标不超过 5 分钟的 fresh password + TOTP；session revoke 后敏感 endpoint 不信 cookie cache。
- 管理端生产 CSP 使用 request nonce/hash，禁止 `unsafe-eval`，设置 `object-src 'none'`、`base-uri 'none'`、精确 `frame-ancestors`；先以 Report-Only 收敛 Trusted Types，再 enforce。
- `hooks.server.ts` 使用静态 canonical auth URL，不信任客户端 `X-Forwarded-*`；只使用 Cloudflare runtime 提供的可信请求信息。
- Security/Privacy 页面不渲染 raw provider body、secret、restricted HTML；日志/错误展示只使用标准 code 和受限摘要。

## 10. SvelteKit 实现约束

- 使用 Cloudflare adapter，server-only 模块不得进入 client bundle。
- `hooks.server.ts` 解析 Better Auth session，并将最小 user/session 放入 `locals`。
- `+layout.server.ts` 加载 membership；每个 mutation endpoint 再做权限检查。
- 管理 API 通过同源 SvelteKit server route/Service Binding；浏览器不直接跨域携带 auth Cookie。
- 表单优先使用 SvelteKit actions/progressive enhancement，长任务使用 job polling/SSE（后续）。
- 页面数据使用 server load；只把 UI 需要的 DTO 序列化到浏览器。
- shared UI primitives 统一 focus、error、menu、dialog、toast 和表格行为。
- 浏览器端 store 只保存临时界面状态，不复制整站服务端事实。

## 11. SDK/管理端测试矩阵

| 层 | 测试 |
| --- | --- |
| SDK core | store/command property tests、abort/race、idempotency、token rotation |
| Embed | Web Test Runner/Vitest DOM、slots/parts、keyboard、axe |
| SSR | Node + Worker runtime import、safe serialization、DSD/fallback snapshot |
| Framework | 各框架 mount/unmount/props/events/SSR hydration contract suite |
| Admin | Svelte component tests、server action auth/RBAC、Playwright 工作流 |
| Cross-origin | 两个不同 localhost origin + API，验证 CORS、popup postMessage、ITP-independent token |
| Cache privacy | 两个 origin/actor/site 对热 cache 顺序请求，验证 public body、private overlay、ETag/304 和 credential no-store |
| DOM security | XSS/KaTeX/Unicode corpus、Trusted Types/CSP report、safe SSR serializer、无第三方 media request |
| Admin security | TOTP enrollment/recovery、fresh session、revocation、BFLA、sensitive view、second approval |
| Visual | light/dark、320/768/1440 宽度、长名称/长单词/深线程截图回归 |

发布前在 vanilla、React SSR、Vue SSR、SvelteKit examples 上运行同一 e2e 行为套件。
