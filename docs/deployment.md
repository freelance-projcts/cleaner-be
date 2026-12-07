# Deployment

Same process as `wad-judging-be`: Docker for self-hosting, or GitHub → Netlify
with a managed (pooled) PostgreSQL such as Neon.

## Docker (self-hosted / any VM or container platform)

```bash
docker compose up --build
```

- `db`: PostgreSQL 17, data persisted in the `cleaner_pgdata` volume.
- `app`: built from the multi-stage `Dockerfile` (Next.js `output: "standalone"`), serving on port 3000.

Before first use, run migrations and seed against the containerized database:

```bash
DATABASE_URL=postgresql://cleaner_user:cleaner_password@localhost:5432/cleaner_db?schema=public npx prisma migrate deploy
DATABASE_URL=postgresql://cleaner_user:cleaner_password@localhost:5432/cleaner_db?schema=public npm run db:seed
```

Set a real `JWT_SECRET` via the environment before running in anything other
than local dev:

```bash
JWT_SECRET=$(openssl rand -hex 48) docker compose up --build
```

`GET /api/health` returns 200 when the app and database are reachable (503
otherwise) — use it for container health checks / load balancer probes.

## Netlify / serverless

The app keeps no business data on the local filesystem (everything is in
Postgres), so it runs unchanged on Netlify's Next.js runtime. The requirements:

1. `DATABASE_URL` pointing at a reachable, **pooled** Postgres instance (Neon,
   Supabase, RDS Proxy, PgBouncer, etc.) — serverless invocations open/close
   connections far more often than a long-running server.
2. `JWT_SECRET` set as a platform secret.
3. `npx prisma migrate deploy` (then `npm run db:seed`) run against the target
   database as part of your release process — not `migrate dev`, which is
   interactive/dev-only.

## Netlify: complete walkthrough from scratch

This assumes nothing is set up yet — a fresh GitHub repo, a fresh production
database, and a fresh Netlify site.

### Step 1 — Get the code onto GitHub

1. Create a new empty repository on [github.com/new](https://github.com/new)
   (do **not** initialize it with a README/`.gitignore` — this project already
   has its own).
2. From the project directory:
   ```bash
   git init
   git remote add origin https://github.com/<your-org>/<your-repo>.git
   git branch -M main
   git add .
   git commit -m "Initial commit"
   git push -u origin main
   ```
3. Double-check `.env` was never committed — it's covered by `.gitignore`, but
   confirm with `git log --all --full-history -- .env` (should print nothing).

### Step 2 — Create the production database

You need **two** connection strings for the same database: a **pooled** one
(for the running app) and a **direct/unpooled** one (for running migrations —
Neon's pooler doesn't support the schema-locking operations Prisma Migrate
needs). `prisma/schema.prisma` already has both wired up:

```prisma
datasource db {
  provider  = "postgresql"
  url       = env("DATABASE_URL")   // pooled - used by the running app
  directUrl = env("DIRECT_URL")     // unpooled - used only by Prisma CLI (migrate/db push)
}
```

As with `wad-judging-be`, we deliberately use a standalone Neon project rather
than Netlify's own `@netlify/database` integration: that integration's
auto-migrations only understand raw SQL or Drizzle, not Prisma Migrate.

1. Sign up at [neon.tech](https://neon.tech) → **Create a project** → pick a
   region close to your users → Postgres 16/17.
2. Project Dashboard → **Connect**, and copy:
   - the **pooled** string (host contains `-pooler`) → `DATABASE_URL`, with
     Prisma pool sizing appended so each serverless instance holds at most one
     connection:
     ```
     postgresql://<user>:<password>@<project>-pooler.<region>.aws.neon.tech/<dbname>?sslmode=require&connection_limit=1&pool_timeout=10
     ```
   - the **direct** string (no `-pooler`) → `DIRECT_URL`:
     ```
     postgresql://<user>:<password>@<project>.<region>.aws.neon.tech/<dbname>?sslmode=require
     ```

(Supabase works the same way — the Supavisor pooled string on port `6543` as
`DATABASE_URL`, the direct connection on port `5432` as `DIRECT_URL`.)

### Step 3 — Run migrations and seed the production database

From your own machine, before the app goes live (and again after any future
migration is added):

```bash
DATABASE_URL="<pooled URL>" DIRECT_URL="<direct URL>" npx prisma migrate deploy
```

Then create the permission catalog, system roles and first super admin. Pick
a real email and a strong password here — they become the production super
admin login:

```bash
DATABASE_URL="<pooled URL>" DIRECT_URL="<direct URL>" \
SEED_SUPER_ADMIN_EMAIL="you@yourcompany.com" \
SEED_SUPER_ADMIN_PASSWORD="<a strong password>" \
npm run db:seed
```

The seed is idempotent: re-running it after a deploy that adds new permission
keys syncs them, and never resets an existing user's password or a role's
permissions.

### Step 4 — Create the Netlify site and connect GitHub

1. [app.netlify.com](https://app.netlify.com) → **Add new site** → **Import an
   existing project** → **GitHub** → select the repository from Step 1.
2. Netlify reads `netlify.toml` and auto-configures the build command
   (`npm run build`) and the `@netlify/plugin-nextjs` runtime.
3. Don't deploy yet — set the environment variables first.

### Step 5 — Set environment variables

Site settings → **Environment variables**:

| Variable | Value |
|---|---|
| `DATABASE_URL` | the **pooled** connection string from Step 2 |
| `DIRECT_URL` | the **direct** connection string (only used by Prisma CLI; safe to add for reference) |
| `JWT_SECRET` | a real random value: `openssl rand -hex 48` |
| `JWT_EXPIRES_IN` | session lifetime, e.g. `4h` or `7d` |
| `CORS_ALLOWED_ORIGINS` | comma-separated frontend origins allowed to call the API with cookies, e.g. `https://your-frontend.netlify.app` |

**Do not set `NODE_ENV` here** — npm skips `devDependencies` (TypeScript,
Prisma CLI) when `NODE_ENV=production` at install time, which breaks the build.
Next.js sets `NODE_ENV=production` itself for the running app.

Never reuse the dev `JWT_SECRET` from `.env.example` in production.

### Step 6 — Deploy and verify

1. Trigger the deploy (Site overview → **Trigger deploy**).
2. Smoke-test on the live URL: `GET /api/health`, sign in as the super admin
   (`POST /api/auth/login`), create a branch, an employee, a user with the
   Staff User role, then sign in as that user and confirm they get 403 on
   `/api/users`. Check `/api-docs` loads.
3. Every subsequent `git push` to `main` triggers a new deploy automatically.
   If a release adds a migration, run Step 3's `migrate deploy` (and the seed,
   if permissions changed) against production as part of that release.

### Troubleshooting `output: "standalone"`

`next.config.ts` sets `output: "standalone"` for the Docker build. If the
Netlify build errors on packaging, remove that line — Netlify traces its own
serverless bundle and doesn't need it.

## Environment variables reference

See [`.env.example`](../.env.example) for the full list with inline descriptions.
