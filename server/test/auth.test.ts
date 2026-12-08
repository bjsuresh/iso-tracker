import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { hashPassword, verifyPassword } from '../src/auth.ts';
import type { Db } from '../src/db.ts';
import { CODE, signup, testServer } from './helpers.ts';

describe('passwords', () => {
  it('verifies the right password and refuses a wrong one', async () => {
    const h = await hashPassword('s3cret-pass');
    assert.match(h, /^scrypt\$/);
    assert.equal(await verifyPassword('s3cret-pass', h), true);
    assert.equal(await verifyPassword('s3cret-pasS', h), false);
  });
});

describe('auth routes', () => {
  let app: FastifyInstance;
  let db: Db;
  before(async () => ({ app, db } = await testServer()));
  after(async () => {
    await app.close();
    await db.close();
  });

  const post = (url: string, payload: object, token?: string) =>
    app.inject({ method: 'POST', url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });

  it('refuses sign-up without the right code', async () => {
    const none = await post('/api/auth/signup', { email: 'a@example.com', password: 'longenough' });
    assert.equal(none.statusCode, 403);
    const wrong = await post('/api/auth/signup', { email: 'a@example.com', password: 'longenough', code: 'nope' });
    assert.equal(wrong.statusCode, 403);
    assert.deepEqual(wrong.json(), { error: 'Wrong sign-up code.' });
  });

  it('checks the email and password', async () => {
    const email = await post('/api/auth/signup', { email: 'not-an-email', password: 'longenough', code: CODE });
    assert.equal(email.statusCode, 400);
    const short = await post('/api/auth/signup', { email: 'a@example.com', password: 'short', code: CODE });
    assert.equal(short.statusCode, 400);
  });

  it('signs up, refuses the same email twice, and signs in', async () => {
    const res = await post('/api/auth/signup', { email: ' Me@Example.com ', password: 'longenough', code: CODE });
    assert.equal(res.statusCode, 201);
    assert.equal(res.json().email, 'me@example.com');
    assert.ok(res.json().token.length >= 40);

    const again = await post('/api/auth/signup', { email: 'me@example.com', password: 'other-pass', code: CODE });
    assert.equal(again.statusCode, 409);

    const wrong = await post('/api/auth/login', { email: 'me@example.com', password: 'wrong-pass' });
    assert.equal(wrong.statusCode, 401);
    const unknown = await post('/api/auth/login', { email: 'nobody@example.com', password: 'longenough' });
    assert.equal(unknown.statusCode, 401);
    assert.deepEqual(unknown.json(), wrong.json(), 'unknown email looks the same as a wrong password');

    const ok = await post('/api/auth/login', { email: 'ME@example.com', password: 'longenough' });
    assert.equal(ok.statusCode, 200);
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${ok.json().token}` } });
    assert.deepEqual(me.json(), { email: 'me@example.com', counts: {} });
  });

  it('needs a live token, and sign-out ends it', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/api/me' })).statusCode, 401);
    const bad = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: 'Bearer nope' } });
    assert.equal(bad.statusCode, 401);

    const token = await signup(app, 'out@example.com');
    // As the app sends it: no body, no content type.
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { authorization: `Bearer ${token}` } });
    assert.equal(out.statusCode, 204);
    const after = await app.inject({ method: 'GET', url: '/api/me', headers: { authorization: `Bearer ${token}` } });
    assert.equal(after.statusCode, 401);
  });

  it('keeps only a hash of the token and password', async () => {
    const token = await signup(app, 'hash@example.com', 'plain-password');
    const { rows: s } = await db.query<{ token_hash: string }>('SELECT token_hash FROM sessions');
    assert.ok(s.every((r) => r.token_hash !== token));
    const { rows: u } = await db.query<{ password_hash: string }>('SELECT password_hash FROM users');
    assert.ok(u.every((r) => !r.password_hash.includes('plain-password')));
  });
});

describe('closed sign-up and rate limit', () => {
  it('refuses sign-up when SIGNUP_CODE is not set', async () => {
    const { app, db } = await testServer({ SIGNUP_CODE: '' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      payload: { email: 'a@example.com', password: 'longenough', code: '' },
    });
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.json(), { error: 'Sign-up is closed on this server.' });
    await app.close();
    await db.close();
  });

  it('limits sign-in tries per minute', async () => {
    const { app, db } = await testServer({ AUTH_PER_MINUTE: '3' });
    const tries = [];
    for (let i = 0; i < 4; i++) {
      tries.push((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'x@example.com', password: 'guess' } })).statusCode);
    }
    assert.deepEqual(tries, [401, 401, 401, 429]);
    await app.close();
    await db.close();
  });
});
