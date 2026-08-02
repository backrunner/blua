// The @cloudflare/vitest-pool-workers runtime provides this module in tests;
// wrangler-generated Env types describe the bound resources. The migration
// bindings are injected via vitest.config.ts miniflare bindings.
declare module 'cloudflare:test' {
  interface D1Migration {
    name: string;
    queries: string[];
  }

  export const env: Env & {
    CONTROL_MIGRATIONS: D1Migration[];
    DATA_MIGRATIONS: D1Migration[];
  };

  export function applyD1Migrations(
    db: D1Database,
    migrations: readonly D1Migration[],
  ): Promise<void>;

  export function createExecutionContext(): ExecutionContext;
}
