import type { FastifyInstance } from 'fastify';
import type { Change, RecordKind, ServerChange, SyncRequest, SyncResponse } from '../../shared/cloud-api.ts';
import { authenticate } from './auth.ts';
import type { Db, Row } from './db.ts';
import { HttpError } from './errors.ts';

const KINDS: RecordKind[] = ['project', 'work', 'doc', 'settings', 'dismissed'];
/** Most changes one request may send. */
export const MAX_PUSH = 500;
/** Most changes one answer holds; the rest come with more: true. */
export const MAX_PULL = 1000;
/** Largest record, as JSON. */
const MAX_RECORD_BYTES = 256 * 1024;

const syncBody = {
  type: 'object',
  required: ['cursor', 'changes'],
  additionalProperties: false,
  properties: {
    cursor: { type: 'integer', minimum: 0 },
    changes: {
      type: 'array',
      maxItems: MAX_PUSH,
      items: {
        type: 'object',
        required: ['kind', 'id', 'changedAt', 'deleted'],
        additionalProperties: false,
        properties: {
          kind: { enum: KINDS },
          // Ids of dismissed records hold a folder path, which can be long.
          id: { type: 'string', minLength: 1, maxLength: 1000 },
          changedAt: { type: 'string', format: 'date-time' },
          deleted: { type: 'boolean' },
          data: { type: 'object' },
        },
      },
    },
  },
} as const;

const keyOf = (c: { kind: string; id: string }) => `${c.kind}:${c.id}`;

function toChange(r: Row): ServerChange {
  const changedAt = r.changed_at instanceof Date ? r.changed_at : new Date(String(r.changed_at));
  const c: ServerChange = {
    kind: r.kind as RecordKind,
    id: String(r.id),
    changedAt: changedAt.toISOString(),
    deleted: Boolean(r.deleted),
    seq: Number(r.seq),
  };
  if (!c.deleted) c.data = r.data;
  return c;
}

/**
 * Checks the changes and keeps the latest one per record. A time in the future (a device clock
 * ahead) counts as now, so that device's changes can't win over later ones from other devices.
 */
function normalize(changes: Change[], now: number): Change[] {
  const latest = new Map<string, Change>();
  for (const c of changes) {
    if (!c.deleted && (c.data === undefined || c.data === null)) {
      throw new HttpError(400, `${keyOf(c)}: data is missing.`);
    }
    if (!c.deleted && JSON.stringify(c.data).length > MAX_RECORD_BYTES) {
      throw new HttpError(400, `${keyOf(c)}: the record is too large.`);
    }
    const t = Date.parse(c.changedAt);
    if (Number.isNaN(t)) throw new HttpError(400, `${keyOf(c)}: changedAt is not a time.`);
    const n: Change = { kind: c.kind, id: c.id, changedAt: new Date(Math.min(t, now)).toISOString(), deleted: c.deleted };
    if (!c.deleted) n.data = c.data;
    const prev = latest.get(keyOf(n));
    if (!prev || prev.changedAt <= n.changedAt) latest.set(keyOf(n), n);
  }
  return [...latest.values()];
}

export function syncRoutes(app: FastifyInstance, db: Db): void {
  app.post<{ Body: SyncRequest }>(
    '/api/sync',
    { schema: { body: syncBody }, preHandler: authenticate(db), bodyLimit: 16 * 1024 * 1024 },
    async (req): Promise<SyncResponse> => {
      const userId = req.userId;
      const changes = normalize(req.body.changes, Date.now());
      return db.tx(async (q) => {
        // Locking the account row makes its pushes run one after another, so seqs are committed
        // in order and a device reading up to some seq never misses a lower one committed later.
        const { rows: user } = await q.query<{ seq: string }>(
          `SELECT seq FROM users WHERE id = $1 ${changes.length ? 'FOR UPDATE' : ''}`,
          [userId],
        );
        const top = Number(user[0].seq);
        // A cursor past the account's last seq means the server's data was reset: start over.
        let cursor = req.body.cursor > top ? 0 : req.body.cursor;
        const out: ServerChange[] = [];
        const written = new Set<number>();
        const answered = new Set<string>();

        if (changes.length) {
          const payload = changes.map((c, i) => ({
            kind: c.kind,
            id: c.id,
            data: c.deleted ? null : c.data,
            deleted: c.deleted,
            changed_at: c.changedAt,
            seq: top + i + 1,
          }));
          // Writes each change unless the server holds a later one for that record.
          const { rows: done } = await q.query<{ kind: string; id: string; seq: string }>(
            `INSERT INTO records (user_id, kind, id, data, deleted, changed_at, seq)
             SELECT $1, x.kind, x.id, x.data, x.deleted, x.changed_at, x.seq
             FROM jsonb_to_recordset($2::jsonb)
               AS x(kind text, id text, data jsonb, deleted boolean, changed_at timestamptz, seq bigint)
             ON CONFLICT (user_id, kind, id) DO UPDATE
               SET data = excluded.data, deleted = excluded.deleted, changed_at = excluded.changed_at, seq = excluded.seq
               WHERE records.changed_at < excluded.changed_at
             RETURNING kind, id, seq`,
            [userId, JSON.stringify(payload)],
          );
          await q.query('UPDATE users SET seq = $2 WHERE id = $1', [userId, top + changes.length]);
          const accepted = new Set(done.map(keyOf));
          done.forEach((r) => written.add(Number(r.seq)));

          // For each refused change, send back the record that won, whatever its seq.
          const refused = changes.filter((c) => !accepted.has(keyOf(c)));
          if (refused.length) {
            const { rows } = await q.query(
              `SELECT r.kind, r.id, r.data, r.deleted, r.changed_at, r.seq
               FROM records r JOIN jsonb_to_recordset($2::jsonb) AS x(kind text, id text)
                 ON r.kind = x.kind AND r.id = x.id
               WHERE r.user_id = $1`,
              [userId, JSON.stringify(refused.map(({ kind, id }) => ({ kind, id })))],
            );
            for (const r of rows) {
              out.push(toChange(r));
              answered.add(keyOf(out[out.length - 1]));
            }
          }
        }

        const { rows } = await q.query(
          `SELECT kind, id, data, deleted, changed_at, seq FROM records
           WHERE user_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
          [userId, cursor, MAX_PULL + 1],
        );
        const more = rows.length > MAX_PULL;
        const page = rows.slice(0, MAX_PULL);
        if (page.length) cursor = Number(page[page.length - 1].seq);
        for (const r of page) {
          const c = toChange(r);
          // The device's own accepted changes: it has them already.
          if (written.has(c.seq) || answered.has(keyOf(c))) continue;
          out.push(c);
        }
        return { changes: out, cursor, more };
      });
    },
  );
}
