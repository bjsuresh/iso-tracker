import pg from 'pg';

export type Row = Record<string, unknown>;

export interface Queryable {
  /** One SQL statement, with $1, $2… parameters. */
  query<R extends Row = Row>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

export interface Db extends Queryable {
  /** Runs fn in a transaction: committed when it returns, rolled back when it throws. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** PostgreSQL from a connection string, e.g. a Neon database. */
export function postgresDb(connectionString: string, onError: (e: Error) => void): Db {
  const pool = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 30_000 });
  // A dropped idle connection must not crash the server; the pool opens a new one.
  pool.on('error', onError);
  return {
    query: <R extends Row>(sql: string, params?: unknown[]) => pool.query<R>(sql, params),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/**
 * PostgreSQL built into the process (PGlite), kept in dataDir, or in memory when dataDir is
 * left out. For local development and tests only: it is a dev dependency.
 */
export async function embeddedDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite(dataDir);
  await db.waitReady;
  const wrap = (q: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }): Queryable => ({
    query: async <R extends Row>(sql: string, params?: unknown[]) => ({ rows: (await q.query(sql, params)).rows as R[] }),
  });
  return {
    ...wrap(db),
    tx: (fn) => db.transaction((t) => fn(wrap(t))),
    close: () => db.close(),
  };
}
