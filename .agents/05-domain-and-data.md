# 领域模型与数据设计

## 1. 数据设计原则

- Control D1 和 data D1 使用独立 schema、迁移序列和 Drizzle client。
- 所有租户业务表都带 `site_id`，唯一约束和索引以 `site_id` 开头。
- 所有租户 relation/query（包括 FTS join、outbox consumer、导入映射）都以 `(site_id, id)` 解析；裸 ID 只用于日志关联，不能单独授权。
- 所有公开 ID 使用 UUIDv7 文本；不得把 D1 自增主键暴露为 API ID。
- 时间统一保存 Unix epoch milliseconds 的 `INTEGER`，API 输出 RFC 3339 UTC。
- SQLite boolean 使用 `INTEGER` + check constraint；枚举使用 `TEXT` + check constraint。
- JSON 列是经过版本化 schema 验证的 `TEXT`，不得存放不可查询的核心状态。
- PII 与 secret 分开分类：公开字段、私密字段、加密字段、不可逆 hash。
- 删除默认为软删除和 tombstone；物理清理由保留策略任务完成。
- schema migration 只能向前执行；破坏性变更采用 expand/backfill/contract。

## 2. 领域关系

```text
User ──< SiteMembership >── Site ──< SiteOrigin
                              │
                              ├──< Page ──< Comment ──< CommentRevision
                              │              ├──< CommentVote
                              │              ├──< Mention
                              │              ├──< CommentAsset >── Asset(R2)
                              │              └──< ModerationDecision
                              │
                              ├──< SiteActor ──< GuestSession
                              ├──< ProviderConfig
                              ├──< Notification ──< NotificationDelivery
                              ├──< Report ──< Appeal / Enforcement
                              ├──< UsageReservation
                              ├──< PrivacyRequest ──< DeletionStep
                              ├──< SecurityEvent
                              ├──< AuditLog
                              └──< OutboxEvent
```

`User` 在 control DB；`SiteActor` 在 data shard 保存该用户在站点内的投影，因此评论查询不需要跨数据库 join。

## 3. Control D1 表

### 3.1 Better Auth 表

Better Auth 当前核心表由其 CLI/adapter schema 生成，至少包括：

- `users`
- `sessions`
- `accounts`
- `verifications`
- `auth_rate_limits`（启用 database rate-limit storage 时）
- Better Auth TOTP/2FA plugin 当前版本生成的表/字段（以 CLI schema 为准）

约束：

- 生成 schema 后纳入本仓库 Drizzle migration，不允许运行时自动改表。
- 表名/字段映射在初始化后冻结；升级 Better Auth 时先生成 schema diff 并人工审查。
- `users.role` 不能替代站点 membership；全局角色仅用于 platform owner/support。
- password account 只由 bootstrap/invite/admin create 流程产生。
- privileged user 必须有强制 TOTP enrollment/verification 状态；backup code 不接受 provider 默认可直接使用的明文保存，配置逐码 hash 或 envelope 加密并验证单次消费。
- 敏感操作直接验证当前 server session、freshness、MFA 和 membership；不能只信可能延迟撤销的 cookie cache 投影。

### 3.2 `sites`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | TEXT PK | UUIDv7 |
| `site_key` | TEXT UNIQUE | 公开、可轮换的接入键 |
| `name` | TEXT | 管理显示名 |
| `status` | TEXT | `active/locked/archived/moving` |
| `shard_id` | TEXT | 只允许部署配置中的枚举 |
| `default_locale` | TEXT | BCP 47 |
| `config_json` | TEXT | 非秘密、版本化站点配置 |
| `config_version` | INTEGER | 每次配置变更递增 |
| `origin_policy_version/privacy_profile_version/budget_policy_version` | INTEGER | 对应安全 policy 变更递增并进入 cache/audit |
| `trust_state` | TEXT | `unverified/probation/active/restricted/suspended/terminated` |
| `created_at/updated_at` | INTEGER | epoch ms |

索引：`UNIQUE(site_key)`、`INDEX(status, updated_at)`、`INDEX(shard_id, id)`。

### 3.3 `site_origins`

| 字段 | 说明 |
| --- | --- |
| `id/site_id` | 主键与站点 |
| `scheme` | 生产仅 `https`；local 可 `http` |
| `host` | punycode/小写规范化 host |
| `port` | 显式或规范默认端口 |
| `match_type` | `exact/subdomain` |
| `enabled` | 是否接受请求 |
| `created_at` | 创建时间 |

唯一约束：`(site_id, scheme, host, port, match_type)`。`subdomain` 只匹配真正的子域，不匹配攻击者控制的字符串后缀。

### 3.4 `site_memberships`

| 字段 | 说明 |
| --- | --- |
| `site_id/user_id` | 复合唯一 |
| `role` | `owner/admin/moderator/analyst` |
| `status` | `invited/active/suspended` |
| `invited_by/created_at/updated_at` | 审计字段 |

最后一个 active owner 不允许被删除或降级。

### 3.5 `provider_configs`

| 字段 | 说明 |
| --- | --- |
| `id/site_id` | config ID 与站点 |
| `kind` | `challenge/moderation/email/push/oauth/asset` |
| `provider` | 构建时 registry 中的 provider name |
| `public_config_json` | 经过 provider schema 验证的非秘密配置 |
| `secret_ciphertext` | AES-GCM envelope，包含 key version/nonce/tag |
| `enabled` | 开关 |
| `version` | 乐观并发版本 |
| `last_tested_at/last_test_status` | 诊断，不含 secret/完整 response |

同一站点可有多个通知目标；唯一约束根据 `kind` 和 provider 业务定义，而不是强制一项。

### 3.6 其他 control 表

- `site_key_history`：轮换宽限期与撤销时间。
- `oauth_provider_settings`：部署级 provider enablement，secret 使用 Worker secret reference。
- `bootstrap_state`：首次 owner 创建状态，只允许 `uninitialized -> initialized`。
- `control_audit_logs`：成员、站点、密钥和 shard 变更，不保存评论正文。
- `data_tasks`：跨 shard 导入/导出/迁移的控制面索引。
- `deployment_privacy_profiles`：controller/processor 联系、region、法规、保留上限、允许 provider 和版本。
- `subprocessor_registry`：provider entity、用途、字段、地区、保留/训练、合同/删除能力和 review 日期。
- `site_trust_history`：站点 trust 状态、reason、evidence 摘要、操作者、expiry 和 appeal reference。
- `kill_switches`：deployment/provider/site + feature scope、mode、reason、owner、expires/version；只允许强类型 scope。
- `security_incidents`：incident ID、severity、state、commander、影响摘要、timeline/evidence references；不保存 secret/restricted 正文。
- `key_metadata`：key purpose/version/status/created/activated/retired，不保存密钥值。

### 3.7 Control audit checkpoint

`control_audit_logs` 使用单调 `sequence`、`previous_hash`、`entry_hash`；业务 action 只通过 append port 写入。`audit_checkpoints` 保存：

- `environment/shard_kind/shard_id`
- `first_sequence/last_sequence/entry_count/head_hash`
- `created_at/signing_key_version/signature/object_key`
- verification status/time/error code

签名 checkpoint 写独立 private R2 并发送到不同权限 sink。R2 Bucket Lock 限制保留期内覆盖/删除，但本方案只宣称 tamper-evident。

## 4. Data shard 表

### 4.1 `pages`

| 字段 | 类型/说明 |
| --- | --- |
| `id` | UUIDv7 PK |
| `site_id` | 站点 scope |
| `page_key` | 站点定义的稳定键，限制长度 |
| `title` | 当前标题 |
| `canonical_url` | 已验证 URL |
| `status` | `active/locked/archived` |
| `author_actor_id` | 可选，用于仅看作者 |
| `comment_count/root_count` | published 聚合计数 |
| `view_count/up_votes/down_votes` | 聚合计数 |
| `content_version` | published thread 的创建、编辑、状态、删除、回复关系或评论公开计数改变时递增；pending 私有变化和逐次 page view 不递增 |
| `created_at/updated_at/last_commented_at` | 时间 |

约束和索引：

- `UNIQUE(site_id, page_key)`
- `INDEX(site_id, status, last_commented_at DESC, id DESC)`
- `INDEX(site_id, updated_at DESC, id DESC)`

页面标题/URL 更新使用 `version` 或 `updated_at` 做乐观并发，避免旧页面视图覆盖新数据。

### 4.2 `site_actors`

统一评论作者投影：

| 字段 | 说明 |
| --- | --- |
| `id/site_id` | actor ID 与站点 |
| `kind` | `user/guest/service` |
| `global_user_id` | 登录用户的 control user ID，可空，无跨库 FK |
| `display_name` | 公开快照来源 |
| `website_url` | 已规范化 URL，可空 |
| `email_ciphertext` | 访客通知所需的加密邮箱，可空 |
| `email_lookup_hash` | 站点作用域 HMAC，用于匹配，不公开 |
| `avatar_key` | 头像对象或 provider key |
| `status` | `active/muted/banned/deleted` |
| `profile_version` | 资料投影版本 |
| `created_at/updated_at` | 时间 |

唯一约束：`(site_id, global_user_id)` 仅对非空值生效；guest 不根据纯邮箱自动合并，避免邮箱猜测接管身份。

### 4.3 `guest_sessions`

- `id/site_id/actor_id`
- `token_hash`：HMAC-SHA-256，原 token 只返回浏览器一次。
- `created_at/expires_at/last_seen_at/revoked_at`
- `origin_hash`：限制 token 的宿主 origin。

guest token 只授予站点内自己评论的有限能力，不允许读取邮箱、通知目标或管理数据。

### 4.4 `comments`

| 字段 | 类型/说明 |
| --- | --- |
| `id` | UUIDv7 PK |
| `site_id/page_id` | 租户和页面 |
| `root_id` | 顶级评论 ID；顶级评论等于自身 ID |
| `parent_id` | 直接父评论，可空 |
| `reply_to_id` | UI 指向的具体评论，可空 |
| `depth` | 实际数据深度，受服务端上限保护 |
| `actor_id` | `site_actors.id` |
| `author_name/author_url/avatar_key/badge_json` | 发布时公开快照 |
| `source_markdown` | 规范化原始正文 |
| `safe_html` | 服务端清洗 HTML |
| `plain_text/excerpt` | 审核、搜索和通知使用 |
| `renderer_version` | 便于批量重渲染 |
| `status` | `pending/published/spam/rejected/deleted` |
| `status_reason` | 稳定 reason code，可空 |
| `risk_score` | 0..1，可空 |
| `up_votes/down_votes/reply_count` | 聚合计数 |
| `pin_rank/pinned_at/pinned_by` | 置顶，可空 |
| `created_at/updated_at/published_at/deleted_at` | 时间 |
| `version` | 乐观并发版本 |

关键索引：

```sql
UNIQUE(site_id, id)
INDEX(site_id, page_id, status, pin_rank DESC, created_at ASC, id ASC)
INDEX(site_id, page_id, status, created_at DESC, id DESC)
INDEX(site_id, page_id, root_id, status, created_at ASC, id ASC)
INDEX(site_id, actor_id, status, created_at DESC, id DESC)
INDEX(site_id, status, created_at DESC, id DESC)
```

热度排序使用有界时间窗计算的 `rank_score`/read model，不在每次请求执行复杂浮点表达式扫描全页。

### 4.5 `comment_revisions`

- `id/site_id/comment_id/revision_no`
- `source_markdown/safe_html/plain_text/renderer_version`
- `edited_by_actor_id`、`edit_reason`、`created_at`

`UNIQUE(site_id, comment_id, revision_no)`。普通用户 API 不返回历史正文；审计保留期结束后根据隐私策略压缩或删除。

### 4.6 `mentions`

- `site_id/comment_id/mentioned_actor_id`
- `source_start/source_end`（可选，用于编辑器）
- `created_at`

`UNIQUE(site_id, comment_id, mentioned_actor_id)`。只接受 UI/API 已解析 actor ID，renderer 根据 display snapshot 输出安全标记。

### 4.7 投票

`comment_votes`：

- `site_id/comment_id/actor_fingerprint/value`
- `value` 为 `1/-1`
- `actor_fingerprint` 是 user ID 或站点作用域设备 HMAC，不是明文设备 ID。
- `UNIQUE(site_id, comment_id, actor_fingerprint)`

`page_votes` 同理，以 `page_id` 替代 comment。投票行和聚合计数使用同一 D1 batch 更新。

### 4.8 页面浏览量

不保存无限增长的逐次访问明细。默认设计：

- `page_view_buckets(site_id, page_id, bucket_start, count)` 保存小时/日桶。
- 在短去重窗口内使用站点作用域 viewer hash 抑制重复计数；该 hash 只保留到窗口结束。
- `pages.view_count` 保存累计近似浏览数。
- UI 文案为“浏览次数”，不得表述为“独立访客”。

精确高基数分析后续使用 Analytics Engine/R2，不挤占 D1 主库。

### 4.9 Assets

`assets`：

- `id/site_id/object_key/state`，state 至少为 `reserved/uploaded_quarantine/inspected/transformed/safe_to_attach/attached/rejected/deleted`
- `sha256/size/media_type/width/height`
- `frame_count/metadata_stripped/decoder_version/scan_version/reject_reason`
- `owner_actor_id/upload_id`
- `created_at/verified_at/attached_at/expires_at/deleted_at`

`comment_assets(site_id, comment_id, asset_id, ordinal, alt_text)` 建立引用。

相同站点内可按 hash 去重，但不能跨站点暴露对象是否存在。对象删除前查询所有有效引用。

### 4.10 Moderation

`moderation_decisions`：

- `id/site_id/comment_id/policy_version`
- `stage`：`sync/async/manual`
- `action/score/reasons_json`
- `provider_traces_json`：只含 provider、model/version、latency、标准 reason、用量，不含 secret。
- `input_hash`：证明对应的正文版本。
- `created_at`

`moderation_feedback`：管理员最终处理、标签和 decision ID，用于离线评估；不自动训练或发送到第三方。

### 4.11 Reports、appeals 与 enforcements

`reports`：

- `id/site_id/target_type/target_id/target_version`
- `reporter_actor_id` 可空；匿名只保存短期 `reporter_fingerprint` HMAC。
- `category`：`spam/scam/harassment/hate/threat/doxxing/restricted/other` 等版本化枚举。
- `details_ciphertext` 或受限纯文本字段；不得复制到普通日志/通知。
- `status/priority/assigned_to/triaged_at/resolved_at/resolution_reason`
- `created_at/updated_at/deadline_at/version`

同 reporter/target/category/窗口在应用层去重；数据库以 idempotency record 防并发重复。举报者信息不进入 target/普通 reviewer DTO。

`appeals`：

- `id/site_id/enforcement_id/appellant_actor_id/status`
- `statement` 有长度/隐私限制，`reviewer_id/decision/reason`
- `created_at/decided_at/version`

原高风险 enforcement 的 reviewer 不能单独成为 appeal 最终 reviewer；该 BFLA 由 policy enforcement 检查。

`enforcements`：

- `id/site_id/subject_type/subject_id/action/scope/status`
- `reason/policy_version/source_decision_id`
- `created_by/approved_by/created_at/effective_at/expires_at/reversed_at`

action 包括链接去活、public hide、pending/quarantine、actor restrict/ban、page/site restrict/suspend。反转新建记录/状态变化，不改写原记录。

`safety_cases` 只保存高风险事件的最小索引和 restricted R2 evidence reference；普通 Moderator 默认不能读取对象。

### 4.12 Usage、privacy 与 security state

`usage_reservations`：

- `id/site_id/actor_fingerprint/operation/provider/resource/window_start`
- `estimated_units/actual_units/status`，status 为 `reserved/settled/released/expired/rejected`
- `idempotency_key/request_id/created_at/expires_at/settled_at`
- `UNIQUE(site_id, operation, idempotency_key)`

`usage_buckets` 保存按 site/budget key/window 分片的 reserved/settled aggregate。site hard cap 可在同一 data shard 原子维护；跨 shard deployment/provider strict budget 使用按 budget key 分片的 Durable Object或经压测的控制面 ledger，不能依赖 POP-local Rate Limit binding。

`actor_restrictions`：site/actor/action/scope/reason/source/created/expires/reversed；IP prefix 与 actor restriction 分开，不能把共享 IP 自动变成永久 actor ban。

`notification_suppressions`：purpose-scoped recipient HMAC、`site|deployment|provider_account` scope、channel/reason/expiry；只用于退订、bounce、投诉、删除或事件止损，不保存可恢复明文 recipient。provider account suppression 与用户全局 `no_contact` 分开建模，不能把一次评论通知失败误写成所有用途永久禁发。

`privacy_requests`：

- `id/site_id/subject_type/subject_id/type/status/deadline_at`
- `verification_method/verified_at/legal_basis_or_denial_reason`
- `created_at/completed_at/version`

`privacy_request_steps` 为 D1、R2、FTS、cache version、notification、export 和 provider 记录 `pending/running/completed/failed/not_applicable`、attempt/error/count/checksum。

`deletion_ledger` 保存 request ID、site、subject/resource HMAC/ID、deletion scope、effective time、backup horizon、verification status 和最小 suppression reason；**不保存已删除正文、邮箱或 IP**。独立备份该表，恢复后先应用再开放 public/outbound traffic。

`legal_holds` 保存 case ID、精确 resource scope、authority、reason、created/expires/reviewer；到期需要重新批准，不允许无 owner 永久 hold。

`security_events`：event ID、site 可空、actor/session class、type/severity、resource IDs、reason、request/correlation ID、policy/config version、created_at。payload 使用 typed allowlist，不接受任意 request body/provider response。

### 4.13 Notifications

`notifications` 是用户站内 inbox：

- `id/site_id/recipient_actor_id/event_id/type`
- `comment_id/page_id/actor_snapshot_json`
- `read_at/created_at`
- `UNIQUE(site_id, recipient_actor_id, event_id, type)`

`actor_notification_targets` 保存登录用户主动绑定的 push 目标：

- `id/site_id/actor_id/channel`，channel 为 `discord/telegram/bark`。
- `public_config_json` 只含安全显示信息；webhook/device/chat credential 使用 AES-GCM envelope。
- `status` 为 `pending/active/paused/revoked`，并记录 `verified_at/last_tested_at/failure_count`。
- 目标只能由所属 actor 管理；站点管理员只能看状态/渠道，默认不能读取或代用个人目标。

`notification_deliveries` 是外部发送状态：

- `id/site_id/event_id/recipient_key/channel/target_kind/target_id`
- `template/version/execution_status/attempt_count/next_attempt_at`
- `provider_message_id/provider_outcome/last_error_code/accepted_at/outcome_at`
- `dedupe_key` UNIQUE

`execution_status` 区分 `provider_accepted`、retry/permanent/unknown；`provider_outcome` 可为 `pending/unavailable/deferred/delivered/bounced/rejected/failed/complained`。没有 provider receipt 时只能称 accepted，不能推导 delivered。

`notification_provider_events` 只保存 `provider/provider_account_ref/event_id/message_id/schema_version/outcome/reason_class/occurred_at`，`UNIQUE(provider_account_ref,event_id)`；不保存 provider event 中的 recipient、subject、SMTP response、raw payload 或其可字典攻击 digest。无法通过 account + message ID 关联的事件进入受限聚合异常，不按 recipient 猜测租户。

目标 secret 和完整邮箱不复制到 delivery/event 行。

### 4.14 Outbox 与幂等

`outbox_events`：

- `id` 即稳定 event ID。
- `site_id/aggregate_type/aggregate_id/type/version`
- `payload_json/occurred_at/dispatched_at/attempt_count/last_error_code`
- `INDEX(dispatched_at, occurred_at)` 用于 drain。

payload 只包含定位所需 ID 和非敏感状态，不复制大段评论正文。

`idempotency_records`：

- `(site_id, actor_fingerprint, operation, key)` UNIQUE
- `request_hash/response_status/response_json/resource_id`
- `created_at/expires_at`

相同 key 但 request hash 不同返回 `409 idempotency_conflict`。

### 4.15 Audit 与任务

- `audit_logs`：actor、action、resource、before/after 摘要、reason、request ID、时间。秘密和正文使用 hash/字段级摘要。
- `audit_chain_heads/audit_checkpoints`：每 shard sequence/head hash 和签名 checkpoint metadata；checkpoint 对象在独立 R2。
- `import_jobs/export_jobs`：状态、schema version、R2 manifest、cursor、counts、error summary。
- `import_id_map`：`(site_id, source_system, source_id) -> local_id`，保证恢复与重跑。

## 5. 线程读取模型

一页线程分两步批量读取：

1. 按 page/status/sort 查询 N 个 root comment。
2. 用 root ID 集合查询每个 root 的首批 replies；用 window function 限制每个 root 数量。

响应为扁平实体 map + root/reply ID 关系，客户端可高效归一化。禁止为每个 root 单独查询回复。

展示深度与数据深度分离：当实际 `depth > nestMax` 时，UI 在视觉上折叠到 `nestMax`，仍保留 `replyToId` 指向和无障碍上下文。

## 6. FTS5

管理搜索使用 D1 支持的 FTS5：

```sql
CREATE VIRTUAL TABLE comments_fts USING fts5(
  comment_id UNINDEXED,
  site_token,
  plain_text,
  author_name,
  tokenize = 'unicode61 remove_diacritics 2'
);
```

- `site_token` 由内部 site ID 生成受控单 token，查询总是带该 term。
- insert/update/delete 通过明确 repository batch 或 trigger 同步；采用哪种方式在 M0 spike 后冻结。
- 搜索结果 join `comments` 再校验 `site_id/status`，不能把 FTS token 当安全边界。
- snippet 输出作为纯文本转义，不直接信任 FTS markup。
- 大规模跨站分析不使用该表。

## 7. R2 key 布局

```text
tmp/{siteId}/{uploadId}/{randomName}
quarantine/{siteId}/{uploadId}/{randomName}
sites/{siteId}/assets/{sha256[0:2]}/{sha256}/original
sites/{siteId}/assets/{sha256[0:2]}/{sha256}/w{width}.{format}
sites/{siteId}/avatars/{actorId}/{profileVersion}.{format}
sites/{siteId}/exports/{jobId}/manifest.json
sites/{siteId}/exports/{jobId}/comments-00001.jsonl.gz
sites/{siteId}/imports/{jobId}/source
restricted/{siteId}/cases/{caseId}/{evidenceId}
backups/{environment}/{database}/{yyyy}/{mm}/{snapshotId}.sql.gz
audit/{environment}/{shardId}/{yyyy}/{mm}/{dd}/{checkpointId}.json
recovery-overlays/{environment}/{snapshotId}/deletion-suppression.jsonl.gz
```

规则：

- 用户提供的文件名只作为清洗后的 metadata，不参与 key 路径。
- 公开 asset Worker 从 D1 reservation/签名 URL 推导权限，不能直接拼任意 key。
- `quarantine/`、`restricted/`、backup、audit 和 recovery overlay 使用独立 private bucket/prefix policy，不通过公共 asset route；restricted 对象默认不在管理列表自动预览。
- `tmp`、失败导入和过期导出配置生命周期删除。
- 备份和导出 bucket 与公开附件 bucket 分开，避免错误公开。

## 8. 数据生命周期

| 数据 | 默认保留 | 删除策略 |
| --- | --- | --- |
| Published comment | 站点存续期 | 用户/管理员软删除后进入策略 |
| Deleted source/revision | 30 天 | 保留期后清空正文，保留最小 tombstone |
| Rejected/spam comment | 90 天 | 可配置，之后清除正文和 PII |
| Report/appeal | case 关闭后按类别/争议期，默认 <= 365 天 | 清除 reporter/statement PII，保留最小处置统计 |
| Restricted safety evidence | 专门 policy/legal hold | 隔离清理；不继承普通 audit 的长期保留 |
| 原始 IP | 不持久化或 <= 24h 加密诊断 | 定时物理删除 |
| IP/设备 hash | 30 天，按用途单独 pepper | 过期删除并支持 pepper rotation |
| 未关联上传 | 24 小时 | cleanup job 删除 R2 + D1 |
| Notification delivery | 90 天 | 保留状态/错误码，清理目标快照 |
| Audit log | 365 天 | 不含正文/secret；合规可配置 |
| Security event | 按 severity 30 至 365 天 | typed 最小字段；事件 hold 需到期 |
| Usage reservation | 完成/过期后短期诊断，默认 30 天 | 清除 actor fingerprint，保留低粒度 aggregate |
| 导出下载 | 7 天 | R2 lifecycle + DB 状态过期 |
| Idempotency record | 24 小时 | scheduled purge |
| Deletion/suppression ledger | 至少最长备份窗口；必要 suppression 按 purpose | 只留 HMAC/ID/reason class，不留正文/明文 recipient |
| Audit checkpoint | 至少覆盖 audit/事件调查窗口 | Bucket Lock + lifecycle；签名/外部锚点 |

部署者必须在隐私政策中说明实际值；站点覆盖不得超过部署级上限。

## 9. 迁移规范

1. migration 文件不可修改已发布内容，只能新增编号。
2. 添加非空列：先 nullable/default，回填，再在后续版本收紧。
3. 删除/重命名：双读或双写一个兼容窗口，完成 backfill 后 contract。
4. FTS/聚合重建以 resumable job 运行，不在 deploy request 中完成。
5. 生产迁移前做远端 schema/容量检查和 staging restore rehearsal。
6. 应用版本声明支持的 `minSchemaVersion/maxSchemaVersion`；不兼容时拒绝启动新路径。
7. Better Auth schema diff 作为单独 review item。
8. 新租户表必须以 `site_id` 开头建立 unique/index，并由 migration test 验证跨 site 同 ID/同业务键。
9. 新 PII/secret/provider 字段在 migration metadata 中声明 classification、purpose、retention、DSR/export/log behavior。

## 10. 数据正确性测试

- 生成随机评论树，验证 root/parent/reply/depth 和 tombstone 不变量。
- 并发投票、回复计数和状态翻转 property test。
- 同一 idempotency key 的并行提交只产生一个 aggregate/outbox。
- 全部关键查询做 `EXPLAIN QUERY PLAN`，禁止意外 table scan/temp sort。
- 导出 -> 空库导入 -> 规范化数据和对象 manifest checksum 对比。
- 删除/保留任务在重复执行和部分 R2 缺失时仍成功。
- 每条 repository test 同时验证 site A 不能看到 site B 数据。
- 为 report/appeal/enforcement 生成并发状态转换，验证 reviewer conflict、expiry 和反转不改写历史。
- usage reservation 并行 reserve/settle/expire 不超过 hard cap且不产生负余额；模拟多 POP edge limit 全部放行时应用 ledger 仍生效。
- DSR 删除覆盖 D1/FTS/R2/cache/notification/export/provider steps；从删除前备份恢复后先重放 ledger，公开/外发路径仍不可见。
- 篡改 audit row、sequence、chain head/checkpoint 时 verifier 必须检测；同时记录 Bucket Lock 只是 tamper-evident 控制。
