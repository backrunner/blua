import { applyD1Migrations, env } from 'cloudflare:test';

await applyD1Migrations(env.CONTROL, env.CONTROL_MIGRATIONS);
await applyD1Migrations(env.DATA_00, env.DATA_MIGRATIONS);
