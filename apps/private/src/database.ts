import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import pg from 'pg';

type Values = (string | number | null)[];
interface Rows {
  rows: Record<string, unknown>[];
  values: unknown[][];
  changes: number;
}
interface Query {
  sql: string;
  params: Values;
}
interface Driver {
  query(q: Query): Promise<Rows>;
  batch(queries: Query[]): Promise<Rows[]>;
  close(): Promise<void>;
}
export type PrivateDatabase = D1Database & { close(): Promise<void> };
function result(row: Rows) {
  return { success: true, results: row.rows, meta: { changes: row.changes } };
}
class Prepared implements Query {
  constructor(
    readonly driver: Driver,
    readonly sql: string,
    readonly params: Values = [],
  ) {}
  bind(...params: Values) {
    return new Prepared(this.driver, this.sql, params);
  }
  async raw() {
    return (await this.driver.query(this)).values;
  }
  async all() {
    return result(await this.driver.query(this));
  }
  async run() {
    return this.all();
  }
  async first(column?: string) {
    const row = (await this.driver.query(this)).rows[0];
    return column ? (row?.[column] ?? null) : (row ?? null);
  }
}
// Drizzle's D1 session uses prepare/bind/raw and atomic batch. Keeping this
// port at the driver boundary lets every HTTP handler run on all three stores.
function binding(driver: Driver): PrivateDatabase {
  const db = {
    prepare: (sql: string) => new Prepared(driver, sql),
    batch: async (q: Prepared[]) => (await driver.batch(q)).map(result),
    close: () => driver.close(),
  };
  return db as unknown as PrivateDatabase;
}
async function migrations(root: string, folder: string) {
  const dir = resolve(root, 'migrations', folder);
  return Promise.all(
    (await readdir(dir))
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map(async (file) => ({
        id: folder + '/' + file,
        sql: await readFile(resolve(dir, file), 'utf8'),
      })),
  );
}
export async function sqliteDatabase(path: string, root: string) {
  const db = new DatabaseSync(path);
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS blua_migrations(id TEXT PRIMARY KEY)',
  );
  const scripts = [...(await migrations(root, 'control')), ...(await migrations(root, 'data'))];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const script of scripts) {
      if (db.prepare('select id from blua_migrations where id=?').get(script.id)) continue;
      db.exec(script.sql);
      db.prepare('insert into blua_migrations(id) values(?)').run(script.id);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  function query({ sql, params }: Query): Rows {
    const statement = db.prepare(sql);
    const columns = statement.columns();
    if (columns.length) {
      statement.setReturnArrays(true);
      const values = statement.all(...(params as SQLInputValue[])) as unknown as unknown[][];
      return {
        values,
        rows: values.map((row) => Object.fromEntries(columns.map((c, i) => [c.name, row[i]]))),
        changes: values.length,
      };
    }
    const changes = statement.run(...params).changes;
    return { values: [], rows: [], changes: Number(changes) };
  }
  return binding({
    query: (q) => Promise.resolve(query(q)),
    batch: (queries) => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const rows = queries.map(query);
        db.exec('COMMIT');
        return Promise.resolve(rows);
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => {
      db.close();
      return Promise.resolve();
    },
  });
}
// Only trusted repository SQL reaches this function. Values stay in bound
// parameters. Preserve question marks in quoted strings and SQL identifiers.
function postgresSql(sql: string) {
  let index = 0;
  // PostgreSQL only accepts unqualified column names in an ON CONFLICT target.
  const normalized = sql.replace(/on conflict \((?:"[\w]+"\."[\w]+"(?:, )?)+\)/gi, (target) =>
    target.replace(/"[\w]+"\./g, ''),
  );
  return normalized.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|\?/g, (m) =>
    m === '?' ? '$' + ++index : m,
  );
}
export async function postgresDatabase(connectionString: string, root: string) {
  pg.types.setTypeParser(pg.types.builtins.INT8, Number);
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    allowExitOnIdle: true,
  });
  pool.on('error', () => undefined);
  const client = await pool.connect();
  let initBroken = false;
  try {
    await client.query('BEGIN');
    await client.query('select pg_advisory_xact_lock(193386954)');
    await client.query('create table if not exists blua_migrations(id text primary key)');
    for (const script of await migrations(root, 'postgres')) {
      if ((await client.query('select id from blua_migrations where id=$1', [script.id])).rowCount)
        continue;
      await client.query(script.sql);
      await client.query('insert into blua_migrations(id) values($1)', [script.id]);
    }
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      initBroken = true;
    }
    throw error;
  } finally {
    client.release(initBroken);
  }
  async function query(client: pg.Pool | pg.PoolClient, q: Query): Promise<Rows> {
    const res = await client.query<unknown[]>({
      text: postgresSql(q.sql),
      values: q.params,
      rowMode: 'array',
    });
    return {
      values: res.rows,
      rows: res.rows.map((row) => Object.fromEntries(res.fields.map((f, i) => [f.name, row[i]]))),
      changes: res.rowCount ?? 0,
    };
  }
  return binding({
    query: (q) => query(pool, q),
    batch: async (queries) => {
      // Counters depend on the collection of votes/replies, including rows a
      // concurrent writer inserts. Retry the SQL batch with a fresh snapshot
      // when PostgreSQL detects incompatible concurrent changes.
      for (let attempt = 0; ; attempt++) {
        const connection = await pool.connect();
        let broken = false;
        try {
          await connection.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          const rows: Rows[] = [];
          for (const statement of queries) rows.push(await query(connection, statement));
          await connection.query('COMMIT');
          return rows;
        } catch (error) {
          try {
            await connection.query('ROLLBACK');
          } catch {
            broken = true;
          }
          const retry =
            error instanceof Error &&
            'code' in error &&
            (error.code === '40001' || error.code === '40P01');
          if (!retry || attempt >= 7) throw error;
        } finally {
          connection.release(broken);
        }
        await delay((5 + Math.random() * 15) * 2 ** attempt);
      }
    },
    close: () => pool.end(),
  });
}
