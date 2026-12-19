# SOREĽ Production Deployment, Security & Operations Guide

## 1. Environments & Modern Supabase Keys
Configure three isolated environments (Development, Staging, Production), each with its own Supabase project:
- **Client-safe variables (Browser / Vite)**:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_*`)
- **Server-only secrets (Vercel Serverless Functions & CLI scripts — NEVER prefix with `VITE_`)**:
  - `SUPABASE_URL`
  - `SUPABASE_SECRET_KEY` (`sb_secret_*`)
  - `IMEI_HASH_SALT` (32-byte random hex, preserved across deployments)
  - `INSPECTION_STORAGE_BUCKET=inspection-evidence`

Legacy `VITE_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` remain supported as fallbacks for backward compatibility, but new deployments should use the modern Publishable and Secret keys.

## 2. Database Migrations & Seed Execution
Note: Supabase Publishable and Secret API keys do **not** provide PostgreSQL DDL migration privileges. Apply migrations using either:
- **Option A — Supabase CLI** (requires `SUPABASE_ACCESS_TOKEN` and your project database password):
  ```bash
  npx supabase link --project-ref <your-project-ref>
  npx supabase db push
  ```
- **Option B — Supabase Dashboard SQL Editor**: Run in exact order:
  1. `supabase/migrations/0001_initial_schema.sql`
  2. `supabase/migrations/0002_rls_and_rbac.sql`
  3. `supabase/migrations/0003_functions_and_triggers.sql`
  4. `supabase/migrations/0004_storage_policies.sql`
  5. `supabase/seed.sql`

Then seed the approved smartphone catalogue (idempotent):
```bash
npm run db:seed
```

## 3. Private Inspection Storage Bucket
Run `node scripts/init-storage.mjs` (or apply `0004_storage_policies.sql`) to ensure `inspection-evidence` exists with `public = false`, 10 MB size limit, and `image/jpeg`, `image/png`, `image/webp` MIME restrictions. Evidence files are accessed exclusively via short-lived signed URLs issued by `/api/admin/inspections/upload-url`.

## 4. Secure Super Admin Bootstrap
Never hardcode admin credentials or use weak defaults. Run interactively or with temporary env vars:
```bash
npm run admin:bootstrap
```
Immediately enroll TOTP MFA on first login.

## 5. Health Monitoring
`GET /api/health` executes a real PostgreSQL query against `public.states`:
- Returns **HTTP 200** (`{ ok: true, data: { status: "healthy", database: "connected" } }`) when operational.
- Returns **HTTP 503** when unconfigured, unreachable, or uninitialized.

## 6. Cloudflare DNS, CDN & WAF + Backups
- Point your domain to Vercel via Cloudflare Proxy (Full Strict TLS).
- Configure WAF rate limiting on `/api/auth/otp/*`, `/api/quotations`, `/api/bookings`, and `/api/orders/track`.
- Enable Supabase Point-in-Time Recovery (PITR) and automated daily backups; test quarterly restores in staging.
