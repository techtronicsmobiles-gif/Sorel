# SOREĽ Database & Supabase Storage Backup, Restore & Staging Verification Plan

> **Important:** Supabase Free projects do **not** provide automated daily backups or Point-in-Time Recovery (PITR). Always complete a verified backup **before** applying migrations `0007`, `0008`, or `0009` on your live database.

---

## 1. Prerequisites on Your Machine
Install the PostgreSQL client utilities (`pg_dump`, `pg_restore`, `psql`) — **either**:
- Install **PostgreSQL 16/17 Client Tools** (or full PostgreSQL) on Windows and add `C:\Program Files\PostgreSQL\<ver>\bin` to your `PATH`, **OR**
- Use **Docker Desktop** with `docker run --rm postgres:16 ...`.

Store all backup files **outside** your Git repository (or ensure `backups/` is ignored in `.gitignore`, never committed) and encrypt archives containing customer PII or inspection photos before uploading to off-site cloud storage (e.g., private Cloudflare R2 bucket or encrypted external drive).

---

## 2. Step-by-Step Backup Procedure

### A. PostgreSQL Logical Backup (`pg_dump`)
1. In **Supabase Dashboard -> Connect**, copy your **Direct** (port `5432`) or **Session Pooler** (port `5432`) connection URI. *(Do not use Transaction Pooler port `6543` for `pg_dump`.)*
2. Run in PowerShell (keep the connection string in a temporary session variable only):
```powershell
New-Item -ItemType Directory -Force -Path "..\sorel-backups" | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmm"
$env:PG_BACKUP_URL = "postgresql://postgres.<your-ref>:<your-db-password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"

# Full custom-format dump of public schema + auth.users/identities + storage metadata
pg_dump --format=custom --no-owner --no-privileges `
  --schema=public --schema=auth --schema=storage `
  "$env:PG_BACKUP_URL" -f "..\sorel-backups\sorel-db-$stamp.dump"

# Also export a plain-SQL public-only snapshot for easy human diffing
pg_dump --format=plain --no-owner --no-privileges --schema=public `
  "$env:PG_BACKUP_URL" -f "..\sorel-backups\sorel-public-$stamp.sql"

Remove-Item Env:PG_BACKUP_URL
```
3. Verify the dump archive is readable and non-empty immediately:
```powershell
pg_restore --list "..\sorel-backups\sorel-db-$stamp.dump" | Select-Object -First 40
```

### B. Supabase Storage Backup (`inspection-evidence` & `catalogue-assets`)
PostgreSQL dumps back up `storage.buckets` and `storage.objects` **metadata**, **NOT** the binary image bytes stored in Supabase Storage! Back up the actual image files with the read-only script in this repo:
```powershell
node scripts/backup-storage.mjs --out "..\sorel-backups\storage-$stamp"
node scripts/backup-storage.mjs --verify "..\sorel-backups\storage-$stamp"
```
This downloads every file in `inspection-evidence` (private) and `catalogue-assets` (public), generates `manifest.json` with SHA-256 checksums, and verifies every local file matches its checksum.

---

## 3. How to Verify Your Backup Can Actually Be Restored (Staging Drill)

Never trust a backup you have not restored. Follow this exact drill on a **separate staging Supabase project** (free 2nd project on Supabase) or a local PostgreSQL instance:

1. **Create a clean staging Supabase project** (region `ap-south-1`, Mumbai).
2. **Restore your `public` schema + data** into staging:
   ```powershell
   $env:STAGING_DB_URL = "postgresql://postgres.<staging-ref>:<staging-password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
   pg_restore --no-owner --no-privileges --schema=public --clean --if-exists `
     --dbname="$env:STAGING_DB_URL" "..\sorel-backups\sorel-db-$stamp.dump"
   ```
   *(Note: On a hosted Supabase staging project, restore `--schema=public` cleanly after ensuring any referenced `auth.users` IDs exist, OR apply `0001`–`0006` + `seed.sql` + `npm run db:seed` cleanly on staging to test fresh migrations + `verify_rls_and_migrations.sql`!)*
3. **Verify row counts match production:**
   ```sql
   SELECT 'brands' AS tbl, COUNT(*) FROM public.brands
   UNION ALL SELECT 'device_models', COUNT(*) FROM public.device_models
   UNION ALL SELECT 'device_variants', COUNT(*) FROM public.device_variants
   UNION ALL SELECT 'pincodes', COUNT(*) FROM public.pincodes
   UNION ALL SELECT 'orders', COUNT(*) FROM public.orders
   UNION ALL SELECT 'profiles', COUNT(*) FROM public.profiles;
   ```
4. **Apply pending migrations on staging in exact order:**
   - Verify `0003` triggers & `0004` storage policies exist (re-apply if missing).
   - Run `0007_series_catalogue_and_booking_sync.sql`.
   - Run `0008_production_hardening_rpcs_and_rate_limits.sql`.
   - Run `0009_fix_orders_pickups_rls_recursion.sql`.
5. **Run the automated transactional RLS & Migration test suite on staging:**
   - Paste and execute `supabase/tests/verify_rls_and_migrations.sql` in the **staging** Supabase SQL Editor (wrapped in `BEGIN; ... ROLLBACK;` — leaves zero test data behind).
   - Confirm output ends with:
     `NOTICE: PASS: All Migrations (0007/0008/0009) and RLS Policies verified with ZERO 42P17 recursion!`
6. **Verify Storage restoration:**
   - Run `node scripts/backup-storage.mjs --verify "..\sorel-backups\storage-$stamp"`.
   - Upload 1 sample backed-up file from `storage-$stamp\catalogue-assets\...` into the staging bucket and verify its public URL / SHA-256 matches `manifest.json`.
   - Upload 1 sample file into staging `inspection-evidence` (private) and confirm unauthenticated public fetch fails (`400`/`404`) while a 120-second signed URL succeeds.

---

## 4. Ongoing Backup Schedule (After Launch)
- **Before upgrading to Supabase Pro:** Run `pg_dump` + `backup-storage.mjs` weekly (or daily via a private GitHub Action uploading encrypted archives to private Cloudflare R2), and test a staging restore once a month.
- **After upgrading to Supabase Pro:** Keep automatic daily Supabase backups enabled **plus** monthly off-platform `pg_dump` + Storage backups so you remain resilient against account-level loss.
