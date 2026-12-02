import { sweepContent } from './content-cleanup.js';
import { articleLink, replyRelations, visibleReply } from './reply-target.js';
import { z } from 'zod';

export interface Mail {
  from: string;
  to: string;
  subject: string;
  text: string;
}
export interface DeliverySettings {
  PUBLIC_ORIGIN?: string;
  MAIL_PROVIDER?: string;
  MAIL_FROM?: string;
  RESEND_API_KEY?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  DISCORD_BOT_TOKEN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  BARK_ORIGIN?: string;
  // Keys are verified Better Auth user IDs. The operator verifies endpoint ownership.
  NOTIFICATION_ROUTES?: string;
  MAINTENANCE_MODE?: string;
}
interface DeliveryEnv extends DeliverySettings {
  CONTENT?: R2Bucket;
  DATA_00: Pick<D1Database, 'prepare'>;
  CONTROL: Pick<D1Database, 'prepare'>;
  EMAIL?: { send(message: Mail): Promise<unknown> };
}
const routeSchema = z.record(
  z.string(),
  z.object({
    discord: z
      .string()
      .regex(/^\d{5,25}$/)
      .optional(),
    telegram: z
      .string()
      .regex(/^-?\d{1,24}$/)
      .optional(),
    bark: z.string().max(200).optional(),
  }),
);
async function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  const result = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  if (!result.ok) throw new Error('Notification provider rejected delivery');
  return result;
}
async function notify(
  env: DeliveryEnv,
  event: { aggregate_id: string; site_id: string },
  smtp?: (message: Mail) => Promise<void>,
) {
  const db = env.DATA_00;
  const target = await db
    .prepare(
      `select a.user_id,c.author_name,p.page_key,p.canonical_url ${replyRelations}
       where c.site_id=? and c.id=? and ${visibleReply} and a.notify=1 and a.status='active'
       and not exists(select 1 from account_bans b where b.user_id=a.user_id)`,
    )
    .bind(event.site_id, event.aggregate_id)
    .first<{
      user_id: string | null;
      author_name: string;
      page_key: string;
      canonical_url: string | null;
    }>();
  if (!target?.user_id) return;
  const origins = await env.CONTROL.prepare(
    "select o.origin from sites s join site_origins o on o.site_id=s.id where s.id=? and s.status in ('active','probation') and o.status='active'",
  )
    .bind(event.site_id)
    .all<{ origin: string }>();
  if (!origins.results.length) return;
  const user = await env.CONTROL.prepare('select email,email_verified from auth_users where id=?')
    .bind(target.user_id)
    .first<{ email: string; email_verified: number }>();
  if (!user?.email_verified) return;
  const rawRoutes = env.NOTIFICATION_ROUTES?.trim() ?? '';
  const channels = routeSchema.parse(JSON.parse(rawRoutes.length > 0 ? rawRoutes : '{}'))[
    target.user_id
  ];
  const subject = 'New reply on Blua';
  const href = articleLink(target.canonical_url, new Set(origins.results.map((o) => o.origin)));
  const text = [
    target.author_name + ' replied to your comment on ' + target.page_key + '.',
    href,
    env.PUBLIC_ORIGIN
      ? 'Notification preferences: ' + new URL('/account', env.PUBLIC_ORIGIN).href
      : null,
  ]
    .filter(Boolean)
    .join('\n');
  // Deduplicate by published reply and channel, including later moderation events.
  const pending: Promise<void>[] = [];
  async function deliver(channel: string, send: () => Promise<unknown>) {
    const lease = -(Date.now() + 180000);
    const claim = await db
      .prepare(
        'insert into deliveries(event_id,channel,sent_at) values(?,?,?) on conflict(event_id,channel) do update set sent_at=excluded.sent_at where deliveries.sent_at<0 and deliveries.sent_at>=? returning event_id',
      )
      .bind(event.aggregate_id, channel, lease, -Date.now())
      .first();
    if (!claim) {
      const existing = await db
        .prepare('select sent_at from deliveries where event_id=? and channel=?')
        .bind(event.aggregate_id, channel)
        .first<{ sent_at: number }>();
      if (existing && existing.sent_at > 0) return;
      throw new Error('Delivery leased by another dispatcher');
    }
    try {
      await send();
    } catch (error) {
      await db
        .prepare('delete from deliveries where event_id=? and channel=? and sent_at=?')
        .bind(event.aggregate_id, channel, lease)
        .run();
      throw error;
    }
    await db
      .prepare('update deliveries set sent_at=? where event_id=? and channel=? and sent_at=?')
      .bind(Date.now(), event.aggregate_id, channel, lease)
      .run();
  }
  function queue(channel: string, send: () => Promise<unknown>) {
    pending.push(deliver(channel, send));
  }
  if (env.MAIL_PROVIDER) {
    queue('email', async () => {
      if (!env.MAIL_FROM) throw new Error('Mail sender required');
      const message: Mail = { from: env.MAIL_FROM, to: user.email, subject, text };
      switch (env.MAIL_PROVIDER) {
        case 'cloudflare':
          if (env.EMAIL) return env.EMAIL.send(message);
          break;
        case 'resend':
          if (env.RESEND_API_KEY)
            return post('https://api.resend.com/emails', message, {
              Authorization: 'Bearer ' + env.RESEND_API_KEY,
              'Idempotency-Key': event.aggregate_id,
            });
          break;
        case 'smtp':
          if (smtp) return smtp(message);
          break;
      }
      throw new Error('Mail transport unavailable');
    });
  }
  if (channels?.telegram && env.TELEGRAM_BOT_TOKEN)
    queue('telegram', () =>
      post('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
        chat_id: channels.telegram,
        text,
        link_preview_options: { is_disabled: true },
      }),
    );
  if (channels?.discord && env.DISCORD_BOT_TOKEN)
    queue('discord', async () => {
      const headers = { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN };
      const dm = z
        .object({ id: z.string().regex(/^\d+$/) })
        .parse(
          await (
            await post(
              'https://discord.com/api/v10/users/@me/channels',
              { recipient_id: channels.discord },
              headers,
            )
          ).json(),
        );
      await post(
        'https://discord.com/api/v10/channels/' + dm.id + '/messages',
        { content: text, allowed_mentions: { parse: [] } },
        headers,
      );
    });
  if (channels?.bark && env.BARK_ORIGIN)
    queue('bark', async () => {
      const response = await post(new URL('/push', env.BARK_ORIGIN).href, {
        device_key: channels.bark,
        title: subject,
        body: text,
      });
      z.object({ code: z.literal(200) }).parse(await response.json());
    });
  const results = await Promise.allSettled(pending);
  if (results.some((r) => r.status === 'rejected'))
    throw new Error('One or more reply channels need a retry');
}
export async function processOutbox(env: DeliveryEnv, smtp?: (message: Mail) => Promise<void>) {
  if (env.MAINTENANCE_MODE === '1') return;
  const db = env.DATA_00;
  const now = Date.now();
  const due = await db
    .prepare(
      "select id from outbox_events where status in ('pending','dispatching') and available_at<=? order by available_at,id limit 25",
    )
    .bind(now)
    .all<{ id: string }>();
  for (const item of due.results) {
    const event = await db
      .prepare(
        "update outbox_events set status='dispatching',attempt_count=attempt_count+1,available_at=? where id=? and status in ('pending','dispatching') and available_at<=? returning site_id,aggregate_id,event_type,attempt_count",
      )
      .bind(Date.now() + 180000, item.id, Date.now())
      .first<{
        site_id: string;
        aggregate_id: string;
        event_type: string;
        attempt_count: number;
      }>();
    if (!event) continue;
    try {
      if (event.event_type === 'comment.created.v1') await notify(env, event, smtp);
      await db
        .prepare(
          "update outbox_events set status='dispatched',dispatched_at=? where id=? and attempt_count=?",
        )
        .bind(Date.now(), item.id, event.attempt_count)
        .run();
    } catch {
      await db
        .prepare('update outbox_events set status=?,available_at=? where id=? and attempt_count=?')
        .bind(
          event.attempt_count >= 8 ? 'failed' : 'pending',
          Date.now() + Math.min(3600000, 30000 * 2 ** event.attempt_count),
          item.id,
          event.attempt_count,
        )
        .run();
    }
  }
  await db
    .prepare('delete from rate_limit_windows where window_start<?')
    .bind(Math.floor(now / 1000) - 3600)
    .run();
  await db.prepare('delete from abuse_blocks where expires_at<=?').bind(now).run();
  await db.prepare('delete from idempotency_records where expires_at<=?').bind(now).run();
  await db
    .prepare('delete from guest_sessions where expires_at<=? or revoked_at is not null')
    .bind(now)
    .run();
  await env.CONTROL.prepare('delete from auth_rate_limits where last_request<?')
    .bind(now - 86400000)
    .run();
  await env.CONTROL.prepare('delete from auth_sessions where expires_at<=?').bind(now).run();
  await env.CONTROL.prepare('delete from auth_verifications where expires_at<=?').bind(now).run();
  if (env.CONTENT) await sweepContent(db, env.CONTENT, now);
}
