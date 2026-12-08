/** Server settings, from environment variables. */
export interface Config {
  port: number;
  host: string;
  /** PostgreSQL connection string. Without it (not in production) the server keeps data in dataDir. */
  databaseUrl: string | undefined;
  /** Folder for the built-in database when there is no DATABASE_URL (local development). */
  dataDir: string;
  /** Needed to create an account. Without it, sign-up is closed. */
  signupCode: string | undefined;
  /** Web addresses allowed to call the API, or true for any. */
  corsOrigins: string[] | true;
  /** Behind a proxy such as Render's: take the client address from X-Forwarded-For. */
  trustProxy: boolean;
  /** Sign-in and sign-up tries per minute from one address. */
  authPerMinute: number;
  logLevel: string;
}

const DEFAULT_ORIGINS = ['https://bjsuresh.github.io', 'http://localhost:4200', 'http://localhost:4321'];

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const databaseUrl = env.DATABASE_URL?.trim() || undefined;
  if (production && !databaseUrl) throw new Error('DATABASE_URL is not set.');
  const origins = (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  return {
    port: Number(env.PORT) || 3000,
    host: env.HOST || (production ? '0.0.0.0' : '127.0.0.1'),
    databaseUrl,
    dataDir: env.DATA_DIR || '.data',
    signupCode: env.SIGNUP_CODE?.trim() || undefined,
    corsOrigins: origins.includes('*') ? true : origins.length ? origins : DEFAULT_ORIGINS,
    trustProxy: env.TRUST_PROXY === 'true' || env.TRUST_PROXY === '1',
    authPerMinute: Number(env.AUTH_PER_MINUTE) || 10,
    logLevel: env.LOG_LEVEL || 'info',
  };
}
