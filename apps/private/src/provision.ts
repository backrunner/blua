import { credentialStatements } from '../../api-worker/src/lib/credentials.js';
import { parseArgs } from 'node:util';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { postgresDatabase, sqliteDatabase } from './database.js';
const { values } = parseArgs({ options: { owner: { type: 'boolean', default: false } } });
const { ACCOUNT_EMAIL, ACCOUNT_PASSWORD, ADMIN_USER_ID } = process.env;
const id = values.owner ? ADMIN_USER_ID : crypto.randomUUID();
if (!id) throw new Error('Set ADMIN_USER_ID to a stable, unique identifier');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const rawDataDir = process.env.BLUA_DATA_DIR?.trim() ?? '';
const dir = resolve(rawDataDir.length > 0 ? rawDataDir : join(root, '.blua'));
await mkdir(dir, { recursive: true, mode: 0o700 });
const databaseUrl = process.env.DATABASE_URL?.trim();
const db = databaseUrl
  ? await postgresDatabase(databaseUrl, root)
  : await sqliteDatabase(join(dir, 'blua.sqlite'), root);
try {
  const statements = await credentialStatements(
    id,
    ACCOUNT_EMAIL ?? '',
    ACCOUNT_PASSWORD ?? '',
    process.env.ACCOUNT_NAME,
  );
  await db.batch(statements.map((s) => db.prepare(s.sql).bind(...s.params)));
  console.log('Provisioned account ' + id);
} finally {
  await db.close();
}
