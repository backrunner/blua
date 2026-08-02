import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

const controlMigrations = await readD1Migrations(
  new URL('../../migrations/control', import.meta.url).pathname,
);
const dataMigrations = await readD1Migrations(
  new URL('../../migrations/data', import.meta.url).pathname,
);

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          CONTROL_MIGRATIONS: controlMigrations,
          DATA_MIGRATIONS: dataMigrations,
        },
      },
    }),
  ],
  test: { globals: true, setupFiles: ['./test/setup.ts'] },
});
