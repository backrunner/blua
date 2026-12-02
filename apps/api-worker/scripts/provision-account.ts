import { credentialStatements } from '../src/lib/credentials.js';
import { writeFile } from 'node:fs/promises';
const { ACCOUNT_EMAIL, ACCOUNT_PASSWORD, ACCOUNT_SQL } = process.env;
if (!ACCOUNT_SQL) throw new Error('Set ACCOUNT_SQL to a new file path');
const id = crypto.randomUUID();
const statements = await credentialStatements(
  id,
  ACCOUNT_EMAIL ?? '',
  ACCOUNT_PASSWORD ?? '',
  process.env.ACCOUNT_NAME,
);
const sql = statements.map((s) => {
  let index = 0;
  return (
    s.sql.replace(/\?/g, () => {
      const value = s.params[index++];
      if (typeof value === 'string') return "'" + value.replaceAll("'", "''") + "'";
      if (typeof value === 'number') return String(value);
      throw new Error('Unbound parameter');
    }) + ';'
  );
});
await writeFile(ACCOUNT_SQL, sql.join('\n') + '\n', { mode: 0o600, flag: 'wx' });
console.log('Provisioned SQL for account ID ' + id);
