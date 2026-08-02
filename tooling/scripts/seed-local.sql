-- Local development seed for the Blua demo site.
-- Idempotent: uses fixed IDs and INSERT OR IGNORE so it can be re-run safely.
-- Apply with: pnpm db:seed:local

INSERT OR IGNORE INTO sites (id, site_key, name, status, created_at, updated_at)
VALUES ('site_demo', 'pk_demo', 'Blua Demo', 'active', 1754000000000, 1754000000000);

INSERT OR IGNORE INTO site_origins (id, site_id, origin, status, created_at)
VALUES
  ('origin_demo_admin_localhost', 'site_demo', 'http://localhost:5173', 'active', 1754000000000),
  ('origin_demo_admin_127', 'site_demo', 'http://127.0.0.1:5173', 'active', 1754000000000),
  ('origin_demo_api_8787', 'site_demo', 'http://127.0.0.1:8787', 'active', 1754000000000),
  ('origin_demo_localhost_8787', 'site_demo', 'http://localhost:8787', 'active', 1754000000000);

INSERT OR IGNORE INTO shard_assignments (site_id, shard_key, version, updated_at)
VALUES ('site_demo', 'DATA_00', 1, 1754000000000);
