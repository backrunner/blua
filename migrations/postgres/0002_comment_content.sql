ALTER TABLE comments ADD COLUMN content_key text;
CREATE INDEX comments_content_key_idx ON comments(content_key);
