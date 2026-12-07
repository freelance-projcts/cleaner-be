@AGENTS.md

Cleaner Management System - backend API (see README.md for the domain, roles/permissions model and conventions).

- Every route handler wraps its body in try/catch and returns `apiErrorResponse(err)`.
- Every endpoint authorizes with `requirePermission(PERMISSIONS.X)` (or `requireSession()` for self-service routes) - never by role name.
- New permission keys go in `src/lib/permissions.ts`, then `npm run db:seed` syncs them to the database.
- Request bodies are validated with Zod schemas from `src/lib/validators.ts` via `parseBody()`.
- Keep `public/openapi/openapi.yaml` and the Postman collection in sync with any route change.
