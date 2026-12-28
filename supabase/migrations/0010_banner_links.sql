ALTER TABLE banners
  ADD COLUMN IF NOT EXISTS banner_href TEXT,
  ADD COLUMN IF NOT EXISTS secondary_cta_label TEXT,
  ADD COLUMN IF NOT EXISTS secondary_cta_href TEXT;

UPDATE banners
SET banner_href = COALESCE(NULLIF(trim(cta_href), ''), '/sell')
WHERE banner_href IS NULL;

UPDATE banners
SET cta_href = '/sell'
WHERE NULLIF(trim(cta_label), '') IS NOT NULL AND NULLIF(trim(cta_href), '') IS NULL;
