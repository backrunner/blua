import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  out: '../../migrations/control',
  schema: './src/control/schema.ts',
  strict: true,
  verbose: true,
});
