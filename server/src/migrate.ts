import type { Db } from './db.ts';

/** Schema changes, in order. Add new ones at the end; never change one that has run. */
const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE users (
       id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
       email text NOT NULL UNIQUE,
       password_hash text NOT NULL,
       -- The last seq given to one of this account's records.
       seq bigint NOT NULL DEFAULT 0,
       created_at timestamptz NOT NULL DEFAULT now()
     )`,
    `CREATE TABLE sessions (
       token_hash text PRIMARY KEY,
       user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
       device text NOT NULL DEFAULT '',
       created_at timestamptz NOT NULL DEFAULT now(),
       last_used_at timestamptz NOT NULL DEFAULT now()
     )`,
    `CREATE INDEX sessions_user ON sessions (user_id)`,
    `CREATE TABLE records (
       user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
       kind text NOT NULL,
       id text NOT NULL,
       data jsonb,
       deleted boolean NOT NULL DEFAULT false,
       changed_at timestamptz NOT NULL,
       seq bigint NOT NULL,
       PRIMARY KEY (user_id, kind, id)
     )`,
    `CREATE UNIQUE INDEX records_user_seq ON records (user_id, seq)`,
  ],
];

export async function migrate(db: Db): Promise<number> {
  return db.tx(async (q) => {
    // Two servers starting at once must not both run a migration.
    await q.query('SELECT pg_advisory_xact_lock(4829173)');
    await q.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const { rows } = await q.query<{ v: number }>('SELECT coalesce(max(version), 0) AS v FROM schema_migrations');
    const done = Number(rows[0].v);
    for (let i = done; i < MIGRATIONS.length; i++) {
      for (const sql of MIGRATIONS[i]) await q.query(sql);
      await q.query('INSERT INTO schema_migrations (version) VALUES ($1)', [i + 1]);
    }
    return MIGRATIONS.length - done;
  });
}
