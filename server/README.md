# ISO Tracker cloud sync server

Keeps your works, projects, ISO docs and settings the same on every device (the phone
app, `localhost`, the public GitHub Pages site). Node.js + TypeScript, Fastify, PostgreSQL.

Node runs the `.ts` files directly (Node 24 type stripping): there is no build step.

## Run it locally

```bash
cd server
nvm use 24
npm install
cp .env.example .env     # sets SIGNUP_CODE=change-me
npm run dev              # http://localhost:3000, restarts on changes
```

Without `DATABASE_URL` the server keeps its data in `server/.data/`, in a PostgreSQL
built into the process (PGlite), so you don't need to install PostgreSQL. To use a real
one, set `DATABASE_URL` in `.env`.

In the app (`npm start` in the project folder), open **Settings → Cloud sync**, enter
`http://localhost:3000`, an email, a password and the sign-up code, and tap
**Create account**.

```bash
npm test                 # API tests, on an in-memory database
npm run typecheck
```

## Deploy (free: Render + Neon)

1. **Database.** Sign up at [neon.tech](https://neon.tech) and create a project in
   region *AWS Asia Pacific (Singapore)*. Copy its connection string
   (`postgresql://…?sslmode=require`).
2. **Server.** Sign up at [render.com](https://render.com) with GitHub, choose
   **New → Blueprint**, and pick the `iso-tracker` repository. Render reads
   [`render.yaml`](../render.yaml). Paste the Neon connection string as `DATABASE_URL`,
   then **Apply**. The first deploy takes a few minutes.
3. **Sign-up code.** In Render, open the `iso-tracker-api` service → **Environment**
   and copy the generated `SIGNUP_CODE`.
4. **Account.** On the public site (or any device), open **Settings → Cloud sync**,
   enter the service URL (e.g. `https://iso-tracker-api.onrender.com`), your email,
   a password and the sign-up code, and tap **Create account**. On your other
   devices, tap **Sign in** with the same email and password.
5. **Optional.** Put the URL in [`src/app/core/cloud.config.ts`](../src/app/core/cloud.config.ts)
   so Settings offers it, and once your account exists, delete `SIGNUP_CODE` in
   Render to close sign-up.

Each push to `main` that changes `server/` deploys again. The free Render service sleeps
after 15 minutes without requests; the next request wakes it, which takes up to a
minute. The app waits for it.

## Settings

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. Required in production. |
| `SIGNUP_CODE` | Needed to create an account. Not set: sign-up is closed. |
| `CORS_ORIGINS` | Web addresses allowed to call the API, comma separated, or `*`. Default: the GitHub Pages site, `http://localhost:4200`, `http://localhost:4321`. The Android app doesn't need one. |
| `TRUST_PROXY` | `true` behind a proxy (Render), so rate limits see the real client address. |
| `AUTH_PER_MINUTE` | Sign-in and sign-up tries per minute from one address. Default 10. |
| `PORT`, `HOST` | Default 3000; host `0.0.0.0` in production, `127.0.0.1` otherwise. |
| `DATA_DIR` | Folder for the built-in database when there is no `DATABASE_URL`. Default `.data`. |

## API

Every answer is JSON. Errors are `{ "error": "message" }`. The types are in
[`shared/cloud-api.ts`](../shared/cloud-api.ts), used by both the app and the server.

| Request | Does |
|---|---|
| `GET /api/health` | `{ ok: true }` when the server and database work. |
| `POST /api/auth/signup` | `{ email, password, code }` → `{ token, email }` |
| `POST /api/auth/login` | `{ email, password }` → `{ token, email }` |
| `POST /api/auth/logout` | Ends the session of the token sent. |
| `GET /api/me` | `{ email, counts }`: how many records the account has. |
| `POST /api/sync` | `{ cursor, changes }` → `{ changes, cursor, more }` |

Requests after sign-in send `Authorization: Bearer <token>`.

## How sync works

- Each project, work, ISO doc, the shared settings, and each "deleted synced work" mark
  is one **record** (table `records`), stored as JSON.
- A device sends the records it changed since its last sync, each with the time it
  changed. Where the server holds a later change for a record, it keeps its own and
  sends it back. A device clock ahead of the server counts as the server's time.
- Each accepted change gets the next number (`seq`) of the account. A device asks for
  the changes after the last number it has (`cursor`), 1000 at a time.
- Deleting keeps the record with `deleted = true`, so other devices delete it too.
- Settings for the Claude Code sync agent (its address, token, auto sync) stay on each
  device; the others are shared.

Passwords are stored as scrypt hashes and session tokens as SHA-256 hashes. A session
ends after 180 days without use.
