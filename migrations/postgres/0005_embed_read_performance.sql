ALTER TABLE comments ADD COLUMN image_width integer;
ALTER TABLE comments ADD COLUMN image_height integer;
CREATE INDEX comments_public_roots_idx ON comments (site_id, page_id, created_at, id)
  WHERE parent_id IS NULL AND status IN ('published','deleted');
CREATE INDEX comments_public_thread_idx ON comments (site_id, page_id, root_id, created_at, id)
  WHERE status IN ('published','deleted');
