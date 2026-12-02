// The structural parent determines threading. reply_to_id, when present,
// identifies the person being addressed. Delivery and the site inbox share this join.
export const replyRelations = `
  from comments c
  join comments parent on parent.id=c.parent_id and parent.site_id=c.site_id and parent.page_id=c.page_id
  join comments target on (target.id=c.reply_to_id or (c.reply_to_id is null and target.id=c.parent_id))
    and target.site_id=c.site_id and target.page_id=c.page_id and coalesce(target.root_id,target.id)=c.root_id
  join comments root on root.id=c.root_id and root.site_id=c.site_id and root.page_id=c.page_id
  join pages p on p.id=c.page_id and p.site_id=c.site_id
  join site_actors a on a.id=target.actor_id and a.site_id=c.site_id`;
export const visibleReply = `c.status='published' and parent.status in ('published','deleted')
  and target.status='published' and root.status in ('published','deleted')
  and p.status in ('active','locked') and c.actor_id<>target.actor_id`;

export function articleLink(value: string | null, origins: ReadonlySet<string>) {
  if (!value) return null;
  const url = URL.parse(value);
  if (
    !url ||
    url.username ||
    url.password ||
    !['https:', 'http:'].includes(url.protocol) ||
    !origins.has(url.origin)
  )
    return null;
  url.hash = '';
  return url.href;
}
