-- ============================================================================
-- SOREĽ Platform - Migration 0004: Private Inspection Storage Bucket & RLS
-- Ensures inspection-evidence is strictly private and accessible only to
-- authorized SOREĽ staff via short-lived signed URLs.
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'inspection-evidence',
  'inspection-evidence',
  FALSE,
  10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "inspection_evidence_staff_read" ON storage.objects;
CREATE POLICY "inspection_evidence_staff_read"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'inspection-evidence'
    AND (
      public.has_permission('inspections.view')
      OR public.has_permission('inspections.edit')
    )
  );

DROP POLICY IF EXISTS "inspection_evidence_staff_upload" ON storage.objects;
CREATE POLICY "inspection_evidence_staff_upload"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'inspection-evidence'
    AND public.has_permission('inspections.edit')
  );

DROP POLICY IF EXISTS "inspection_evidence_admin_delete" ON storage.objects;
CREATE POLICY "inspection_evidence_admin_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'inspection-evidence'
    AND public.has_role('super_admin')
  );
