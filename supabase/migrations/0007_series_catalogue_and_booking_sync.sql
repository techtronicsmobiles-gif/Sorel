-- ============================================================================
-- SOREĽ Platform - Migration 0007: Normalized Mobile Series, Catalogue Metadata,
-- Serviceability Configuration, Public Catalogue Storage & Booking Sync Support
-- ============================================================================

-- 1. Normalized Brand -> Mobile Series -> Mobile Model hierarchy
CREATE TABLE IF NOT EXISTS device_series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE RESTRICT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  display_order INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_id, name)
);

CREATE INDEX IF NOT EXISTS idx_device_series_brand ON device_series(brand_id, is_active) WHERE deleted_at IS NULL;

-- 2. Enrich brands, device_models, device_variants for full dynamic management
ALTER TABLE brands
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

ALTER TABLE device_models
  ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES device_series(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS model_number TEXT,
  ADD COLUMN IF NOT EXISTS specifications JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS display_order INT NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

ALTER TABLE device_variants
  ADD COLUMN IF NOT EXISTS max_price NUMERIC(12,2) CHECK (max_price >= 0),
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

-- 3. Enrich serviceability tables
ALTER TABLE pincodes
  ADD COLUMN IF NOT EXISTS serviceable_days JSONB NOT NULL DEFAULT '["Mon","Tue","Wed","Thu","Fri","Sat"]'::jsonb,
  ADD COLUMN IF NOT EXISTS pickup_charge NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (pickup_charge >= 0);

-- 4. Booking recovery reference column (maps legacy localStorage bookings idempotently)
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS client_booking_ref TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS booking_source TEXT NOT NULL DEFAULT 'web';

-- 5. Backfill device_series from existing seeded device_models safely (idempotent)
INSERT INTO device_series (brand_id, slug, name, display_order, is_active)
SELECT DISTINCT
  m.brand_id,
  lower(regexp_replace(b.slug || '-' || COALESCE(NULLIF(m.series, ''), split_part(m.name, ' ', 1) || '-series'), '[^a-zA-Z0-9]+', '-', 'g')) AS slug,
  COALESCE(NULLIF(m.series, ''), split_part(m.name, ' ', 1) || ' Series') AS name,
  100,
  TRUE
FROM device_models m
JOIN brands b ON b.id = m.brand_id
WHERE m.deleted_at IS NULL
ON CONFLICT DO NOTHING;

UPDATE device_models m
SET series_id = s.id
FROM device_series s
JOIN brands b ON b.id = s.brand_id
WHERE m.brand_id = s.brand_id
  AND m.series_id IS NULL
  AND s.name = COALESCE(NULLIF(m.series, ''), split_part(m.name, ' ', 1) || ' Series');

-- 6. RLS & Grants for device_series
ALTER TABLE device_series ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_active_series" ON device_series;
CREATE POLICY "public_read_active_series" ON device_series FOR SELECT
  USING ((is_active = TRUE AND deleted_at IS NULL) OR public.is_employee());

DROP POLICY IF EXISTS "admin_manage_series" ON device_series;
CREATE POLICY "admin_manage_series" ON device_series FOR ALL
  USING (public.has_permission('catalogue.edit'));

GRANT SELECT ON TABLE device_series TO anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE device_series TO service_role;

-- 7. Trigger for updated_at on device_series
DROP TRIGGER IF EXISTS trg_device_series_updated_at ON device_series;
CREATE TRIGGER trg_device_series_updated_at
  BEFORE UPDATE ON device_series
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 8. Public catalogue-assets storage bucket policies (separate from private inspection-evidence)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'catalogue-assets',
  'catalogue-assets',
  TRUE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE
SET public = TRUE,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];

DROP POLICY IF EXISTS "catalogue_assets_public_read" ON storage.objects;
CREATE POLICY "catalogue_assets_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'catalogue-assets');

DROP POLICY IF EXISTS "catalogue_assets_admin_write" ON storage.objects;
CREATE POLICY "catalogue_assets_admin_write"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'catalogue-assets' AND public.has_permission('catalogue.edit'));

DROP POLICY IF EXISTS "catalogue_assets_admin_update" ON storage.objects;
CREATE POLICY "catalogue_assets_admin_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'catalogue-assets' AND public.has_permission('catalogue.edit'));

DROP POLICY IF EXISTS "catalogue_assets_admin_delete" ON storage.objects;
CREATE POLICY "catalogue_assets_admin_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'catalogue-assets' AND public.has_permission('catalogue.edit'));
