import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { embeddedDb, postgresDb, type Db } from './db.ts';
import { migrate } from './migrate.ts';

const cfg = loadConfig();
const log = { level: cfg.logLevel };

let db: Db;
if (cfg.databaseUrl) {
  db = postgresDb(cfg.databaseUrl, (e) => console.error('database connection error:', e.message));
} else {
  console.log(`No DATABASE_URL: keeping data in ${cfg.dataDir}/ (built-in PostgreSQL, for development).`);
  db = await embeddedDb(cfg.dataDir);
}

const applied = await migrate(db);
const app = await buildApp(db, cfg, log);
if (applied) app.log.info(`applied ${applied} database migration(s)`);
if (!cfg.signupCode) app.log.info('SIGNUP_CODE is not set: sign-up is closed');

await app.listen({ port: cfg.port, host: cfg.host });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await db.close();
    process.exit(0);
  });
}
