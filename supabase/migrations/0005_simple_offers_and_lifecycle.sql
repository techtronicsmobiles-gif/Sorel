-- ============================================================================
-- SOREĽ Platform - Migration 0005: Simple Customer + Admin Workflow,
-- Historical Booking Snapshots, Offer Revisions & Manual Payment Recording
-- ============================================================================

-- 1. Add simple workflow statuses to order_status_enum (idempotent)
ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'NEW_BOOKING';
ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'VISIT_PENDING';
ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'VISIT_SCHEDULED';
ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'VISITED';
ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'OFFER_SENT';
ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'PAYMENT_COMPLETED';
ALTER TYPE order_status_enum ADD VALUE IF NOT EXISTS 'PURCHASE_COMPLETED';

-- 2. Historical snapshot columns on orders so future catalogue/pricing edits
--    never alter existing customer bookings.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS brand_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS model_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS variant_label_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS district_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS city_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS pincode_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS assessment_answers_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS actual_purchase_price NUMERIC(12,2) CHECK (actual_purchase_price >= 0),
  ADD COLUMN IF NOT EXISTS customer_offer_response TEXT CHECK (customer_offer_response IN ('PENDING', 'ACCEPTED', 'REJECTED'));

-- 3. Dedicated offers table with immutable revision history.
--    When an admin revises a price, the old offer becomes SUPERSEDED and a new
--    revision row is inserted — never silently overwriting previous offers.
CREATE TABLE IF NOT EXISTS offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  revision_number INT NOT NULL CHECK (revision_number > 0),
  estimated_price_snapshot NUMERIC(12,2) NOT NULL CHECK (estimated_price_snapshot >= 0),
  offered_price NUMERIC(12,2) NOT NULL CHECK (offered_price > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'SENT' CHECK (status IN ('SENT', 'ACCEPTED', 'REJECTED', 'SUPERSEDED')),
  notes TEXT,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  responded_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  response_reason TEXT,
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, revision_number)
);

-- At most one active SENT offer per order at any time
CREATE UNIQUE INDEX IF NOT EXISTS idx_offers_single_active_sent
  ON offers (order_id)
  WHERE status = 'SENT';

-- At most one ACCEPTED offer per order
CREATE UNIQUE INDEX IF NOT EXISTS idx_offers_single_accepted
  ON offers (order_id)
  WHERE status = 'ACCEPTED';

CREATE INDEX IF NOT EXISTS idx_offers_order_created
  ON offers (order_id, revision_number DESC);

-- Enable RLS on offers
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "offers_select_owner_or_admin" ON offers;
CREATE POLICY "offers_select_owner_or_admin" ON offers FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM orders o
    WHERE o.id = offers.order_id
      AND (o.customer_id = auth.uid() OR public.has_role('super_admin'))
  )
);

DROP POLICY IF EXISTS "offers_admin_manage" ON offers;
CREATE POLICY "offers_admin_manage" ON offers FOR ALL USING (
  public.has_role('super_admin')
);

-- 4. Extend payments table for manual admin recording (Cash/UPI/IMPS/NEFT/Bank)
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS payment_date DATE,
  ADD COLUMN IF NOT EXISTS recorded_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS remarks TEXT;

-- Allow CASH as a valid manual payment method alongside UPI/IMPS/NEFT/BANK_TRANSFER
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_method_check;
ALTER TABLE payments
  ADD CONSTRAINT payments_method_check
  CHECK (method IN ('UPI', 'IMPS', 'NEFT', 'BANK_TRANSFER', 'CASH'));

-- 5. Scalability indexes for paginated admin booking lists & dashboard filters
CREATE INDEX IF NOT EXISTS idx_orders_created_desc
  ON orders (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_district_status_created
  ON orders (district_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_model_id
  ON orders (model_id);
