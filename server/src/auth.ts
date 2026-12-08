import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AuthRequest, AuthResponse, MeResponse } from '../../shared/cloud-api.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import { HttpError } from './errors.ts';

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in account, set by authenticate. */
    userId: number;
  }
}

// ---- passwords and tokens ---------------------------------------------------

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;
/** A session not used for this long must sign in again. */
const SESSION_DAYS = 180;

function scryptKey(password: string, salt: Buffer, length: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, length, opts, (e, key) => (e ? reject(e) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptKey(password, salt, KEY_LENGTH, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, N, r, p, salt, key] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const opts = { N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem };
  const actual = await scryptKey(password, Buffer.from(salt, 'base64url'), expected.length, opts);
  return timingSafeEqual(actual, expected);
}

/** Compares two secrets in a time that does not depend on how much of them matches. */
export function sameSecret(a: string, b: string): boolean {
  const h = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

/** Sessions keep only the hash of their token, so a copy of the database can't sign in. */
const tokenHash = (token: string) => createHash('sha256').update(token).digest('base64url');

// A sign-in with an unknown email still checks a password, so it takes as long as a real one.
let dummyHash: Promise<string> | undefined;

// ---- routes -----------------------------------------------------------------

const authBody = {
  type: 'object',
  required: ['email', 'password'],
  additionalProperties: false,
  properties: {
    email: { type: 'string', minLength: 3, maxLength: 254 },
    password: { type: 'string', minLength: 1, maxLength: 200 },
    code: { type: 'string', maxLength: 200 },
    device: { type: 'string', maxLength: 100 },
  },
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function authRoutes(app: FastifyInstance, db: Db, cfg: Config): void {
  const authLimit = { rateLimit: { max: cfg.authPerMinute, timeWindow: '1 minute' } };

  async function newSession(userId: number, device = ''): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await db.query('INSERT INTO sessions (token_hash, user_id, device) VALUES ($1, $2, $3)', [
      tokenHash(token),
      userId,
      device.slice(0, 100),
    ]);
    return token;
  }

  app.post<{ Body: AuthRequest }>(
    '/api/auth/signup',
    { schema: { body: authBody }, config: authLimit },
    async (req, reply): Promise<AuthResponse> => {
      if (!cfg.signupCode) throw new HttpError(403, 'Sign-up is closed on this server.');
      if (!req.body.code || !sameSecret(req.body.code.trim(), cfg.signupCode)) {
        throw new HttpError(403, 'Wrong sign-up code.');
      }
      const email = req.body.email.trim().toLowerCase();
      if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address.');
      if (req.body.password.length < 8) throw new HttpError(400, 'Use a password of at least 8 characters.');
      const { rows } = await db.query<{ id: string }>(
        'INSERT INTO users (email, password_hash) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id',
        [email, await hashPassword(req.body.password)],
      );
      if (!rows.length) throw new HttpError(409, 'There is already an account with this email. Sign in instead.');
      reply.code(201);
      return { token: await newSession(Number(rows[0].id), req.body.device), email };
    },
  );

  app.post<{ Body: AuthRequest }>(
    '/api/auth/login',
    { schema: { body: authBody }, config: authLimit },
    async (req): Promise<AuthResponse> => {
      const email = req.body.email.trim().toLowerCase();
      const { rows } = await db.query<{ id: string; password_hash: string }>(
        'SELECT id, password_hash FROM users WHERE email = $1',
        [email],
      );
      const ok = rows.length
        ? await verifyPassword(req.body.password, rows[0].password_hash)
        : await verifyPassword(req.body.password, await (dummyHash ??= hashPassword('not a password'))).then(() => false);
      if (!ok) throw new HttpError(401, 'Wrong email or password.');
      await db.query(`DELETE FROM sessions WHERE last_used_at < now() - interval '${SESSION_DAYS} days'`);
      return { token: await newSession(Number(rows[0].id), req.body.device), email };
    },
  );

  app.post('/api/auth/logout', { preHandler: authenticate(db) }, async (req, reply) => {
    await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(bearer(req)!)]);
    reply.code(204);
  });

  app.get('/api/me', { preHandler: authenticate(db) }, async (req): Promise<MeResponse> => {
    const { rows: user } = await db.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [req.userId]);
    const { rows } = await db.query<{ kind: string; n: string }>(
      'SELECT kind, count(*) AS n FROM records WHERE user_id = $1 AND NOT deleted GROUP BY kind',
      [req.userId],
    );
    return { email: user[0].email, counts: Object.fromEntries(rows.map((r) => [r.kind, Number(r.n)])) };
  });
}

function bearer(req: FastifyRequest): string | undefined {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
  return m?.[1];
}

/** preHandler: lets the request through only with a live session token; sets req.userId. */
export function authenticate(db: Db) {
  return async (req: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const token = bearer(req);
    if (!token) throw new HttpError(401, 'Sign in first.');
    const { rows } = await db.query<{ user_id: string }>(
      `UPDATE sessions SET last_used_at = now()
       WHERE token_hash = $1 AND last_used_at > now() - interval '${SESSION_DAYS} days'
       RETURNING user_id`,
      [tokenHash(token)],
    );
    if (!rows.length) throw new HttpError(401, 'Your sign-in has ended. Sign in again.');
    req.userId = Number(rows[0].user_id);
  };
}
