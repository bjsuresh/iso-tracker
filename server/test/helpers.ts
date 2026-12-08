import type { FastifyInstance } from 'fastify';
import type { AuthResponse, Change, SyncResponse } from '../../shared/cloud-api.ts';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { embeddedDb, type Db } from '../src/db.ts';
import { migrate } from '../src/migrate.ts';

export const CODE = 'test-signup-code';

/** A server on a fresh in-memory database. */
export async function testServer(env: Record<string, string> = {}): Promise<{ app: FastifyInstance; db: Db; cfg: Config }> {
  const cfg = loadConfig({ SIGNUP_CODE: CODE, AUTH_PER_MINUTE: '1000', ...env });
  const db = await embeddedDb();
  await migrate(db);
  const app = await buildApp(db, cfg, false);
  return { app, db, cfg };
}

export async function signup(app: FastifyInstance, email = 'me@example.com', password = 'correct horse'): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/auth/signup', payload: { email, password, code: CODE } });
  if (res.statusCode !== 201) throw new Error(`signup: ${res.statusCode} ${res.body}`);
  return res.json<AuthResponse>().token;
}

export async function sync(
  app: FastifyInstance,
  token: string,
  cursor: number,
  changes: Change[] = [],
): Promise<SyncResponse> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/sync',
    headers: { authorization: `Bearer ${token}` },
    payload: { cursor, changes },
  });
  if (res.statusCode !== 200) throw new Error(`sync: ${res.statusCode} ${res.body}`);
  return res.json<SyncResponse>();
}

export function work(id: string, changedAt: string, task = 'Program development', deleted = false): Change {
  return deleted
    ? { kind: 'work', id, changedAt, deleted: true }
    : { kind: 'work', id, changedAt, deleted: false, data: { id, task, hours: 2 } };
}
