ALTER TABLE comments ADD COLUMN image_key text;
ALTER TABLE comments ADD COLUMN image_description text;
CREATE INDEX comments_image_key_idx ON comments (image_key);
CREATE INDEX comments_site_image_idx ON comments (site_id, image_key);
