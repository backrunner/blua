ALTER TABLE guest_sessions ADD COLUMN auth_session_id text;
CREATE TABLE reply_reads (
  actor_id text NOT NULL REFERENCES site_actors(id) ON DELETE CASCADE,
  comment_id text NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  read_at bigint NOT NULL,
  PRIMARY KEY (actor_id, comment_id)
);
CREATE INDEX comments_actor_idx ON comments(site_id, actor_id);
CREATE INDEX comments_reply_target_idx ON comments(reply_to_id);
CREATE INDEX comments_parent_idx ON comments(parent_id);
CREATE INDEX site_actors_avatar_idx ON site_actors(avatar_key);
UPDATE pages SET
  comment_count = (SELECT count(*) FROM comments c JOIN comments root
    ON root.id = coalesce(c.root_id, c.id) AND root.site_id=c.site_id AND root.page_id=c.page_id
    WHERE c.page_id=pages.id AND c.status IN ('published','deleted') AND root.status IN ('published','deleted')),
  content_version = content_version + 1
WHERE EXISTS (SELECT 1 FROM comments root WHERE root.page_id=pages.id
  AND root.parent_id IS NULL AND root.status NOT IN ('published','deleted'));
