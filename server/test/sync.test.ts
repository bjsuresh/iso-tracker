import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../src/db.ts';
import { MAX_PULL } from '../src/sync.ts';
import { signup, sync, testServer, work } from './helpers.ts';

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-01T11:00:00.000Z';
const T3 = '2026-12-01T12:00:00.000Z';

describe('sync', () => {
  let app: FastifyInstance;
  let db: Db;
  before(async () => ({ app, db } = await testServer()));
  after(async () => {
    await app.close();
    await db.close();
  });

  it('needs a token', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/sync', payload: { cursor: 0, changes: [] } });
    assert.equal(res.statusCode, 401);
  });

  it('gives one device the changes another device sent', async () => {
    const token = await signup(app, 'two-devices@example.com');
    const pushed = await sync(app, token, 0, [work('w1', T1), work('w2', T1)]);
    assert.deepEqual(pushed.changes, [], 'own accepted changes are not sent back');
    assert.equal(pushed.cursor, 2);

    const other = await sync(app, token, 0);
    assert.deepEqual(
      other.changes.map((c) => [c.id, c.seq, (c.data as { task: string }).task]),
      [['w1', 1, 'Program development'], ['w2', 2, 'Program development']],
    );
    assert.equal(other.cursor, 2);
    assert.equal(other.more, false);

    const nothing = await sync(app, token, 2);
    assert.deepEqual(nothing, { changes: [], cursor: 2, more: false });
  });

  it('keeps the later change and sends back the winner to the device that lost', async () => {
    const token = await signup(app, 'conflict@example.com');
    await sync(app, token, 0, [work('w1', T2, 'phone edit')]);

    const late = await sync(app, token, 1, [work('w1', T1, 'older desktop edit')]);
    assert.equal(late.changes.length, 1);
    assert.equal((late.changes[0].data as { task: string }).task, 'phone edit');
    assert.equal(late.changes[0].changedAt, T2);

    const newer = await sync(app, token, 1, [work('w1', T3, 'newest edit')]);
    assert.deepEqual(newer.changes, []);
    const check = await sync(app, token, 0);
    assert.equal((check.changes[0].data as { task: string }).task, 'newest edit');
  });

  it('sends deletions to other devices', async () => {
    const token = await signup(app, 'delete@example.com');
    await sync(app, token, 0, [work('w1', T1)]);
    await sync(app, token, 1, [work('w1', T2, '', true)]);
    const other = await sync(app, token, 1);
    assert.deepEqual(other.changes, [{ kind: 'work', id: 'w1', changedAt: T2, deleted: true, seq: 2 }]);
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${token}` } });
    assert.deepEqual(me.json().counts, {}, 'deleted records are not counted');
  });

  it('treats a time in the future as now', async () => {
    const token = await signup(app, 'clock@example.com');
    await sync(app, token, 0, [work('w1', '2099-01-01T00:00:00.000Z', 'clock ahead')]);
    const now = new Date(Date.now() + 1000).toISOString();
    await sync(app, token, 1, [work('w1', now, 'real later edit')]);
    const check = await sync(app, token, 0);
    assert.equal((check.changes[0].data as { task: string }).task, 'real later edit');
  });

  it('keeps accounts apart', async () => {
    const a = await signup(app, 'a@example.com');
    const b = await signup(app, 'b@example.com');
    await sync(app, a, 0, [work('same-id', T1, 'from a')]);
    await sync(app, b, 0, [work('same-id', T1, 'from b')]);
    const fromA = await sync(app, a, 0);
    assert.deepEqual(fromA.changes.map((c) => (c.data as { task: string }).task), ['from a']);
  });

  it('pages long answers', async () => {
    const token = await signup(app, 'many@example.com');
    const n = MAX_PULL + 20;
    for (let i = 0; i < n; i += 500) {
      const batch = Array.from({ length: Math.min(500, n - i) }, (_, k) => work(`w${i + k}`, T1));
      await sync(app, token, i, batch);
    }
    const first = await sync(app, token, 0);
    assert.equal(first.changes.length, MAX_PULL);
    assert.equal(first.more, true);
    const second = await sync(app, token, first.cursor);
    assert.equal(second.changes.length, 20);
    assert.equal(second.more, false);
    assert.equal(second.cursor, n);
  });

  it('starts over when the cursor is past the server data', async () => {
    const token = await signup(app, 'reset@example.com');
    await sync(app, token, 0, [work('w1', T1)]);
    const res = await sync(app, token, 999);
    assert.deepEqual(res.changes.map((c) => c.id), ['w1']);
    assert.equal(res.cursor, 1);
  });

  it('refuses bad changes', async () => {
    const token = await signup(app, 'bad@example.com');
    const send = (changes: unknown) =>
      app.inject({ method: 'POST', url: '/api/sync', headers: { authorization: `Bearer ${token}` }, payload: { cursor: 0, changes } });
    assert.equal((await send([{ kind: 'nope', id: 'x', changedAt: T1, deleted: true }])).statusCode, 400);
    assert.equal((await send([{ kind: 'work', id: 'x', changedAt: T1, deleted: false }])).statusCode, 400);
    assert.equal((await send([{ kind: 'work', id: 'x', changedAt: 'yesterday', deleted: true }])).statusCode, 400);
    const big = await send([{ kind: 'work', id: 'x', changedAt: T1, deleted: false, data: { t: 'x'.repeat(300_000) } }]);
    assert.equal(big.statusCode, 400);
    assert.match(big.json().error, /too large/);
    assert.deepEqual((await sync(app, token, 0)).changes, [], 'nothing was written');
  });
});
