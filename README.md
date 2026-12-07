# Cleaner Management System — Backend API

REST API for managing a cleaning company's system users, roles and
permissions, employees, branches and system configuration variables.

Built the same way as `wad-judging-be`: a Next.js App Router project used as
an API server (Route Handlers under `src/app/api/**`), Prisma + PostgreSQL,
and cookie/Bearer JWT session auth — one deployable unit for Docker or Netlify.

## Tech stack

- **Runtime**: Next.js 16 Route Handlers (TypeScript, strict mode)
- **Database**: PostgreSQL via Prisma ORM (migrations in `prisma/migrations`)
- **Auth**: bcrypt-hashed passwords, JWT session in an HTTP-only cookie (or `Authorization: Bearer <token>`), permission-based access control enforced server-side
- **Validation**: Zod (`src/lib/validators.ts`)
- **Testing**: Node's built-in test runner (`node:test`) — unit + integration
- **Docs**: OpenAPI 3 spec + Swagger UI at `/api-docs`, Postman collection in `postman/`

## Roles and permissions

Access is controlled by **permissions**, not by role names. Every endpoint
checks one permission key (e.g. `employees.create`); a role is just a named
set of permission keys that can be granted or removed at any time.

| Module | Permission keys |
|---|---|
| Users | `users.view`, `users.create`, `users.update`, `users.delete` |
| Roles | `roles.view`, `roles.create`, `roles.update`, `roles.delete`, `roles.assign_permissions` |
| Employees | `employees.view`, `employees.create`, `employees.update`, `employees.delete` |
| Branches | `branches.view`, `branches.create`, `branches.update`, `branches.delete` |
| System configs | `system_configs.view`, `system_configs.create`, `system_configs.update`, `system_configs.delete` |

**Visibility:** the `*.view` keys double as visibility flags. A frontend calls
`GET /api/auth/me` (or reads the login response) to get the signed-in user's
`permissions` array and shows a menu/page/button only when the matching key
is present. The server enforces the same keys on every request, so hiding
something in the UI is never the only protection.

Seeded roles (created by `npm run db:seed`):

| Role | Code | Default permissions |
|---|---|---|
| Super Admin | `SUPER_ADMIN` | Everything, always (can't be edited or deleted) |
| Admin | `ADMIN` | All users, employees and branches permissions; `roles.view`; `system_configs.view` + `.update` |
| Staff User | `STAFF_USER` | `employees.view/create/update`, `branches.view` |

The Admin and Staff User defaults are only applied when the seed first
creates those roles — after that, changes made through the API are kept
(re-running the seed never overwrites them). New custom roles can be created
through `POST /api/roles`.

### Granting and removing access

- `GET /api/roles/:id` — the role plus a **permission matrix** (every catalog
  permission grouped by module, flagged `granted: true/false`).
- `PATCH /api/roles/:id/permissions` — `{ "grant": [...], "revoke": [...] }`.
- `PUT /api/roles/:id/permissions` — `{ "permissionKeys": [...] }` replaces the whole set.

Changes take effect on the affected users' **very next request** —
permissions are read from the database on every call, not stored in the
session token.

### Safety rules (enforced server-side)

- No public sign-up: users are created by someone with `users.create`. The first super admin comes from the seed.
- Only a super admin can create/edit/deactivate/delete super admin users or assign the super admin role.
- Nobody can grant a permission they don't hold themselves (no privilege escalation via role editing).
- Users can't change their own role, deactivate themselves or delete themselves; the last active super admin can't be removed.
- Seeded (system) roles can't be deleted; a role can't be deleted while users hold it.
- Deactivating a user, resetting their password, or the user changing their own password revokes their existing sessions immediately (`User.sessionVersion`).

### Adding a permission for a new feature

1. Add the key to `PERMISSIONS` and `PERMISSION_CATALOG` in `src/lib/permissions.ts`.
2. Guard the new route with `await requirePermission(PERMISSIONS.NEW_KEY)`.
3. Run `npm run db:seed` (also safe in production) to sync the catalog, then grant the key to roles through the API.

## Data model

| Table | Fields |
|---|---|
| `users` | name, email (unique), mobileNumber, passwordHash (bcrypt), roleId, isActive, lastLoginAt |
| `roles` | code (unique, immutable), name (unique), description, isSuperAdmin, isSystem |
| `permissions` | key (unique), module, name, description — synced from code |
| `role_permissions` | roleId + permissionId |
| `employees` | id, epfNo (unique), serviceNo (unique), name, nic (unique), appointDate, address, mobileNumber, gender, branchId |
| `branches` | name (unique), address, city, contactNumber (optional), email (optional) |
| `system_configs` | key (unique, immutable), displayName, value, valueType (`STRING`/`NUMBER`/`BOOLEAN`/`JSON`), description |

**Passwords** are hashed with bcrypt (a one-way hash, stronger than
reversible encryption) and the hash is never returned by any endpoint.

**Assumptions** (easy to change in `src/lib/validators.ts` / `prisma/schema.prisma`):

- Employee: EPF No, Service No, name, NIC, appoint date, gender and branch are required; address and mobile number are optional. EPF No, Service No and NIC are each unique.
- NIC must be a Sri Lankan NIC — 9 digits + V/X (old) or 12 digits (new); stored upper-cased.
- Branch: name, address and city are required; contact number and email are optional. Branch names are unique.
- A branch with employees can't be deleted — move them first (`PATCH /api/employees/:id` with a new `branchId`).

### System configs in business logic

`src/lib/system-config.ts` has typed helpers for reading variables by key,
each with a fallback used until an admin creates the variable:

```ts
import { getConfigNumber, getConfigBoolean } from "@/lib/system-config";

const maxHours = await getConfigNumber("MAX_SHIFT_HOURS", 8);
const autoAssign = await getConfigBoolean("AUTO_ASSIGN_BRANCH", false);
```

Values are validated against their `valueType` when created/updated, and API
responses include both the stored `value` (text) and the parsed `typedValue`.

## API overview

All routes are under `/api`. List endpoints return
`{ items, total, page, pageSize, totalPages }` and accept `page`, `pageSize`
(max 100) and `search`. Errors are `{ "error": "message" }` with 400/401/403/404/409.

| Method | Path | Permission |
|---|---|---|
| POST | `/auth/login` | public |
| POST | `/auth/logout` | public |
| GET | `/auth/me` | public (returns `user: null` when signed out) |
| GET / PATCH | `/profile` | signed in |
| POST | `/profile/change-password` | signed in |
| GET / POST | `/users` | `users.view` / `users.create` |
| GET / PATCH / DELETE | `/users/:id` | `users.view` / `users.update` / `users.delete` |
| POST | `/users/:id/reset-password` | `users.update` |
| GET | `/permissions` | `roles.view` |
| GET / POST | `/roles` | `roles.view` / `roles.create` |
| GET / PATCH / DELETE | `/roles/:id` | `roles.view` / `roles.update` / `roles.delete` |
| GET / PUT / PATCH | `/roles/:id/permissions` | `roles.view` / `roles.assign_permissions` |
| GET / POST | `/branches` | `branches.view` / `branches.create` |
| GET / PATCH / DELETE | `/branches/:id` | `branches.view` / `branches.update` / `branches.delete` |
| GET / POST | `/employees` | `employees.view` / `employees.create` |
| GET / PATCH / DELETE | `/employees/:id` | `employees.view` / `employees.update` / `employees.delete` |
| GET / POST | `/system-configs` | `system_configs.view` / `system_configs.create` |
| GET / PATCH / DELETE | `/system-configs/:id` | `system_configs.view` / `system_configs.update` / `system_configs.delete` |
| GET | `/health` | public |

Filters: users `roleId`, `isActive`; branches `city`, `all=true`; employees
`branchId`, `gender`, `sortBy` (`name`, `epfNo`, `serviceNo`, `appointDate`,
`createdAt`), `sortOrder`; system configs `key`, `valueType`.

Full request/response schemas: Swagger UI at **`/api-docs`** (raw spec at
`/openapi/openapi.yaml`), or import
`postman/Cleaner-Management-System.postman_collection.json` into Postman
(run *Auth › Login* first — it stores the token for every other request).

## Getting started (local development)

### 1. Database

Either run Postgres via Docker:

```bash
docker compose up -d db
```

...or point `DATABASE_URL` in `.env` at any Postgres instance you already
have running. Copy `.env.example` to `.env` and fill in the values (`.env` is
gitignored).

### 2. Install dependencies

```bash
npm install
```

### 3. Run migrations and seed data

```bash
npm run db:migrate
npm run db:seed
```

The seed creates the permission catalog, the three system roles and the first
super admin:

- Super admin: `superadmin@cleaner.test` / `SuperAdmin@12345` (override with
  `SEED_SUPER_ADMIN_EMAIL` / `SEED_SUPER_ADMIN_PASSWORD`; change the password
  after the first login in any shared environment)

Everything else (users, branches, employees, configs) is created through the API.

### 4. Run the app

```bash
npm run dev
```

The API is at http://localhost:3000/api and Swagger UI at http://localhost:3000/api-docs.

## Testing

```bash
npm test                  # unit tests (no DB required)
npm run test:integration  # integration tests - starts a dev server on port 4173,
                          # requires a running, migrated & seeded database
npm run test:all
```

Integration tests sign in as the seeded super admin and create their own
throwaway roles, users, branches, employees and configs.

## Docker

```bash
docker compose up --build
```

This starts Postgres and the app (multi-stage `Dockerfile`, Next.js
`output: "standalone"`). Run migrations/seed against the containerized DB as
above, pointing `DATABASE_URL` at `localhost:5432` (the compose file publishes it).

## Deployment

See [`docs/deployment.md`](docs/deployment.md) — Docker or Netlify (GitHub →
Netlify with a Neon/Supabase Postgres), same process as `wad-judging-be`.

## Project structure

```
prisma/              Prisma schema, migrations, seed script
public/openapi/      OpenAPI spec served to /api-docs
postman/             Postman collection
src/app/api/         Route handlers (one folder per resource)
src/app/api-docs/    Swagger UI page
src/lib/             Auth, permissions, Prisma client, validators, per-module helpers
src/proxy.ts         CORS for /api/** (Next.js 16's renamed middleware)
tests/unit/          DB-free unit tests
tests/integration/   API tests against a real dev server + database
docs/                Deployment guide
```
