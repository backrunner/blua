import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  out: '../../migrations/data',
  schema: './src/data/schema.ts',
  strict: true,
  verbose: true,
});
