# SOREĽ Production Deployment, Security, Backup & Operations Guide

## Free Render testing deployment

The `render-testing` branch includes a Render Blueprint for a single Free web service. It serves the production build, customer pages, admin portal, and Node API on one HTTPS origin.

1. In Render, create a Blueprint from the SOREL repository, select the `render-testing` branch and use `render.yaml`. Review the Free instance selection.
2. Enter the staging project's `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and existing `IMEI_HASH_SALT` in Render's environment form. The API reads the same project URL as the frontend.
3. For a fresh staging database, complete the migration, storage, and admin setup below. In Supabase Auth, set the Site URL and allowed redirects to match the assigned Render HTTPS address. Configure email delivery before inviting external testers.
4. Open `/login` as a customer and `/admin` as an authorized staff member. Verify a test booking appears for the customer and in the admin dashboard. Check that a customer cannot open another customer's order or load the admin dashboard data.

Render Free can sleep after 15 minutes idle. The first tester to open the site may wait for the service to start. The testing server sends a noindex header on all pages.

## 1. Environments & Secret Separation
Maintain separate Supabase projects for **Staging** and **Production**.

- **Client-safe browser variables (`VITE_*` ONLY):**
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_*`)
  - `VITE_SITE_ORIGIN` (e.g. `https://sorel.in` — required for production canonical URLs, `sitemap.xml`, `robots.txt`, and Open Graph cards)
  - `VITE_TURNSTILE_SITE_KEY` *(optional Cloudflare Turnstile public site key — enables anti-bot widget on pickup booking)*
  - `VITE_API_BASE_URL` *(set ONLY if frontend and API are hosted on different origins, e.g. `https://api.sorel.in`)*
  - `VITE_SENTRY_DSN` *(optional)*
- **Server-only secrets (NEVER prefix with `VITE_` and NEVER commit to Git):**
  - `SUPABASE_URL`
  - `SUPABASE_SECRET_KEY` (`sb_secret_*`)
  - `IMEI_HASH_SALT` (64-character random hex string; keep identical across all deploys so IMEI hashes stay consistent)
  - `INSPECTION_STORAGE_BUCKET=inspection-evidence`
  - `CATALOGUE_STORAGE_BUCKET=catalogue-assets`
  - `ALLOWED_ORIGINS` (comma-separated frontend origins when frontend & API are separated)
  - `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` *(optional; if unset, distributed rate limiting uses PostgreSQL `check_rate_limit` from Migration `0008`)*
  - `TURNSTILE_SECRET_KEY` *(optional Cloudflare Turnstile server-side anti-bot check)*

## 2. Exact Database Migration & Seed Order
> **Do not apply destructive migrations or reset production data.** Apply forward-only SQL files in Supabase Dashboard -> **SQL Editor** (or via `supabase db push`) in exact numerical order:

1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_rls_and_rbac.sql`
3. `supabase/migrations/0003_functions_and_triggers.sql`
4. `supabase/migrations/0004_storage_policies.sql`
5. `supabase/migrations/0005_simple_offers_and_lifecycle.sql`
6. `supabase/migrations/0006_grants_for_data_api.sql`
7. `supabase/migrations/0007_series_catalogue_and_booking_sync.sql`
8. `supabase/migrations/0008_production_hardening_rpcs_and_rate_limits.sql`
9. `supabase/migrations/0009_fix_orders_pickups_rls_recursion.sql`
10. `supabase/seed.sql` *(safe to rerun — uses `ON CONFLICT DO NOTHING` and `WHERE NOT EXISTS`)*

Then run the idempotent Node scripts locally against your target environment:
```powershell
npm install
npm run db:seed
npm run storage:init
```

### Safe Cleanup for Historical Duplicate Seed Rows (Optional Review Procedure)
If `supabase/seed.sql` was executed multiple times before `0008`, duplicate rows may exist in `pickup_slots` or `faqs`. **Do not blindly `DELETE` slots** because historical `orders.pickup_slot_id` rows may reference them. Instead, run this reviewed transaction in Supabase SQL Editor:
```sql
BEGIN;

-- 1. Re-point any orders referencing duplicate global pickup_slots to the earliest canonical slot
WITH ranked AS (
  SELECT id, lower(label) AS k,
         FIRST_VALUE(id) OVER (PARTITION BY lower(label) ORDER BY created_at, id) AS canonical_id,
         ROW_NUMBER() OVER (PARTITION BY lower(label) ORDER BY created_at, id) AS rn
  FROM public.pickup_slots
  WHERE city_id IS NULL
)
UPDATE public.orders o
SET pickup_slot_id = r.canonical_id
FROM ranked r
WHERE o.pickup_slot_id = r.id AND r.rn > 1;

-- 2. Delete unreferenced duplicate global pickup_slots
WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY lower(label) ORDER BY created_at, id) AS rn
  FROM public.pickup_slots
  WHERE city_id IS NULL
)
DELETE FROM public.pickup_slots
WHERE id IN (SELECT id FROM ranked WHERE rn > 1);

-- 3. Remove duplicate FAQs keeping the oldest record per question
WITH ranked_faqs AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY lower(question) ORDER BY created_at, id) AS rn
  FROM public.faqs
)
DELETE FROM public.faqs
WHERE id IN (SELECT id FROM ranked_faqs WHERE rn > 1);

COMMIT;
```

## 3. Supabase Auth & Email Configuration
Customer accounts use **Supabase Email + Password**, **Passwordless Email Code (OTP)**, and **Password Recovery** (no hardcoded demo OTPs).
1. In **Supabase -> Authentication -> URL Configuration**:
   - Set **Site URL** to your live domain (e.g. `https://sorel.in`).
   - Add Redirect URLs: `https://sorel.in/**`, `https://www.sorel.in/**`, and `http://localhost:5173/**`.
2. In **Supabase -> Authentication -> SMTP Settings**:
   - Configure Custom SMTP (e.g. Resend `smtp.resend.com`, port `465`) so signup, email OTP, and password reset emails do not hit Supabase's default 2 emails/hour cap.
3. Enable **TOTP MFA** for your Super Admin account after bootstrap.

## 4. Secure Super Admin Bootstrap
Never store admin passwords in source code or `.env` files. Run once per environment:
```powershell
$env:BOOTSTRAP_SUPER_ADMIN_EMAIL="admin@yourdomain.in"
$env:BOOTSTRAP_SUPER_ADMIN_NAME="SOREĽ Super Admin"
$env:BOOTSTRAP_SUPER_ADMIN_PASSWORD="Strong-14+-Character-Passphrase!"
npm run admin:bootstrap
Remove-Item Env:BOOTSTRAP_SUPER_ADMIN_PASSWORD
```

## 5. Hosting & Deployment Options
> **Provider Commercial Terms Note (verify current official pricing pages at signup):**
> - **Vercel Hobby (Free)** prohibits commercial/revenue-generating use; commercial launches require **Vercel Pro** (or a host allowing commercial free tiers).
> - **Cloudflare Pages (Free)** allows commercial use for the static Vite frontend (`dist`).
> - **Render Free Web Service** spins down after ~15 minutes idle (~1 minute cold start) and is not intended for production SLAs; **Render Starter** keeps the Node server always-on.

### Option A: Separate Frontend (Cloudflare Pages) + Node API (Render / Railway)
1. **API Service (`scripts/dev-api.mjs` / `npm run start:api`):**
   - Binds automatically to `process.env.PORT` on `0.0.0.0` with graceful `SIGTERM`/`SIGINT` shutdown and 30s request timeout.
   - Start command: `npm run start:api`
   - Set server-only env vars + `ALLOWED_ORIGINS=https://sorel.in,https://www.sorel.in`.
2. **Frontend Service (Cloudflare Pages):**
   - Build command: `npm run build`
   - Output directory: `dist`
   - Set `VITE_*` env vars including `VITE_API_BASE_URL=https://api.sorel.in` (or proxy `/api/*` via a Cloudflare Worker/Pages Function on the same domain).
   - Ensure SPA fallback serves `index.html` for client routes (`/sell/*`, `/admin/*`, `/track`, `/account/*`).

### Option B: Single-Host Deployment (Vercel Pro for Commercial Production)
- `npm run build` runs `vite build && node scripts/prerender-seo.mjs`, producing prerendered static HTML for public routes (`/`, `/sell`, `/sell/<brand>`, `/sell/<brand>/<model>`, `/contact`, `/track`, `/image-credits`), static `dist/404.html`, `dist/sitemap.xml`, and `dist/robots.txt`.
- `vercel.json` enables `cleanUrls: true`, routes `/api/(.*)` to `api/[...route].js`, sets `X-Robots-Tag: noindex, nofollow` on `/admin/*`, `/account/*`, `/booking/*`, `/login`, and `/api/*`, and avoids a blind catch-all rewrite so unknown URLs return real HTTP `404` responses via `dist/404.html`.
- Configure both `VITE_*` (including `VITE_SITE_ORIGIN`) and server-only environment variables in Vercel Project Settings.

## 6. Backup & Restore Procedure (Database + Storage)
Supabase Free plans do **not** include automatic daily backups; Supabase Pro includes automatic daily backups (verify PITR availability per plan). Regardless of plan, maintain tested off-platform backups:

### PostgreSQL Backup (`pg_dump`)
```bash
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" | gzip > sorel-db-$(date -u +%Y%m%d).dump.gz
```
Store encrypted copies in private off-site storage (e.g. private Cloudflare R2 bucket or encrypted archive) with 30-day retention.

### Storage Files Backup (`inspection-evidence` & `catalogue-assets`)
Export object lists and download private `inspection-evidence` & public `catalogue-assets` buckets periodically via a server-side script using `SUPABASE_SECRET_KEY` (or Supabase CLI/rclone S3 compatibility) into private encrypted backup storage.

### Testing Restoration (Run Monthly in a Non-Production DB)
1. Create a fresh staging/local PostgreSQL database.
2. Restore the latest dump:
   ```bash
   gunzip -c sorel-db-YYYYMMDD.dump.gz | pg_restore --clean --if-exists --no-owner --dbname="$STAGING_TEST_DATABASE_URL"
   ```
3. Verify row counts on `orders`, `offers`, `payments`, `inspections`, `brands`, `device_models`, `pincodes`, and `audit_logs`, and run `GET /api/health` against staging.

## 7. Health Endpoint, Logging, Monitoring & Inactivity Warning
- **Health Endpoint:** `GET /api/health` runs a live `SELECT id FROM states LIMIT 1` query, returning HTTP `200` when operational and HTTP `503` when unconfigured or unreachable, with `Cache-Control: no-store, private` and zero secret exposure.
- **Structured Logging:** Server errors and lifecycle events emit JSON logs with sensitive keys (`token`, `secret`, `password`, `authorization`, `otp`, `imei`) redacted.
- **Monitoring & Alerts:** Point an uptime monitor (e.g. UptimeRobot / Better Stack) at `GET /api/health` for immediate downtime alerts, and configure `VITE_SENTRY_DSN` for frontend error alerts.
- **Important Inactivity Caveat:** Do **not** rely on periodic `/api/health` pings as a guaranteed bypass for free-tier database inactivity pauses (such as Supabase Free's 7-day inactivity pause). For real commercial production uptime, upgrade the database plan to a paid tier without inactivity pauses.
