-- ============================================================================
-- SOREĽ Platform - Migration 0001: Core Normalized PostgreSQL Schema
-- All timestamps in UTC (TIMESTAMPTZ), UUID primary keys, NUMERIC(12,2) money.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- ----------------------------------------------------------------------------
-- Enums
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE order_status_enum AS ENUM (
    'REQUESTED',
    'CONFIRMED',
    'PICKUP_ASSIGNED',
    'PICKUP_SCHEDULED',
    'PICKUP_FAILED',
    'PICKED_UP',
    'INSPECTION_PENDING',
    'INSPECTION_COMPLETED',
    'OFFER_PENDING',
    'OFFER_ACCEPTED',
    'OFFER_REJECTED',
    'PAYMENT_PENDING',
    'PAYMENT_PROCESSING',
    'PAID',
    'COMPLETED',
    'CANCELLED',
    'RETURN_SCHEDULED',
    'RETURNED',
    'DISPUTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_status_enum AS ENUM (
    'PENDING',
    'INITIATED',
    'PROCESSING',
    'VERIFIED',
    'PAID',
    'FAILED',
    'REVERSED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE pickup_status_enum AS ENUM (
    'ASSIGNED',
    'SCHEDULED',
    'EN_ROUTE',
    'ARRIVED',
    'PICKED_UP',
    'FAILED',
    'RESCHEDULED',
    'CANCELLED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE inspection_status_enum AS ENUM (
    'PENDING',
    'IN_PROGRESS',
    'SUBMITTED',
    'VERIFIED',
    'REJECTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE inventory_status_enum AS ENUM (
    'ACQUIRED',
    'IN_STORAGE',
    'UNDER_REFURBISHMENT',
    'READY_FOR_DISPOSITION',
    'RESERVED',
    'DISPOSED',
    'ARCHIVED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE ticket_status_enum AS ENUM (
    'OPEN',
    'IN_PROGRESS',
    'AWAITING_CUSTOMER',
    'RESOLVED',
    'CLOSED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 1. Identity, Profiles & RBAC
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email CITEXT UNIQUE,
  phone TEXT UNIQUE,
  phone_verified_at TIMESTAMPTZ,
  avatar_url TEXT,
  user_type TEXT NOT NULL DEFAULT 'customer' CHECK (user_type IN ('customer', 'employee')),
  mfa_enforced BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  requires_city_scope BOOLEAN NOT NULL DEFAULT FALSE,
  requires_mfa BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  module TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('view', 'create', 'edit', 'approve', 'delete', 'export', 'manage')),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  assigned_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, role_id)
);

-- ----------------------------------------------------------------------------
-- 2. Locations & Serviceability (Database-driven, no hardcoded districts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS districts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id UUID NOT NULL REFERENCES states(id) ON DELETE RESTRICT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  launch_order INT NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (state_id, name)
);

CREATE TABLE IF NOT EXISTS cities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  district_id UUID NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (district_id, name)
);

CREATE TABLE IF NOT EXISTS pincodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id UUID NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
  district_id UUID NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  code CHAR(6) NOT NULL UNIQUE CHECK (code ~ '^[0-9]{6}$'),
  area_name TEXT,
  is_serviceable BOOLEAN NOT NULL DEFAULT TRUE,
  pickup_lead_days INT NOT NULL DEFAULT 1 CHECK (pickup_lead_days >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pickup_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id UUID REFERENCES cities(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  max_bookings INT NOT NULL DEFAULT 10 CHECK (max_bookings > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_city_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  district_id UUID REFERENCES districts(id) ON DELETE CASCADE,
  city_id UUID REFERENCES cities(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (district_id IS NOT NULL OR city_id IS NOT NULL),
  UNIQUE (user_id, district_id, city_id)
);

CREATE TABLE IF NOT EXISTS addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Home',
  recipient_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  line1 TEXT NOT NULL,
  line2 TEXT,
  landmark TEXT,
  district_id UUID NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  city_id UUID NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
  pincode_id UUID NOT NULL REFERENCES pincodes(id) ON DELETE RESTRICT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. Smartphone Catalogue
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  logo_url TEXT,
  logo_public_id TEXT,
  display_order INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS device_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE RESTRICT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  series TEXT,
  release_year INT,
  image_url TEXT,
  image_public_id TEXT,
  image_source_url TEXT,
  image_attribution TEXT,
  has_face_id BOOLEAN NOT NULL DEFAULT FALSE,
  has_fingerprint BOOLEAN NOT NULL DEFAULT TRUE,
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_id, name)
);

CREATE TABLE IF NOT EXISTS device_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id UUID NOT NULL REFERENCES device_models(id) ON DELETE CASCADE,
  sku TEXT NOT NULL UNIQUE,
  ram_gb INT,
  storage_gb INT NOT NULL CHECK (storage_gb > 0),
  label TEXT NOT NULL,
  colours JSONB NOT NULL DEFAULT '[]'::jsonb,
  base_price NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (base_price >= 0),
  min_price NUMERIC(12,2) NOT NULL DEFAULT 500.00 CHECK (min_price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Dynamic Assessment Engine
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS assessment_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL CHECK (category IN (
    'display', 'touchscreen', 'body', 'battery', 'camera',
    'audio', 'charging', 'buttons', 'connectivity', 'biometrics',
    'repair_history', 'water_damage', 'accessories'
  )),
  step_group TEXT NOT NULL DEFAULT 'functional',
  question_text TEXT NOT NULL,
  help_text TEXT,
  input_type TEXT NOT NULL DEFAULT 'single_choice' CHECK (input_type IN ('single_choice', 'boolean', 'multi_choice')),
  applies_when JSONB NOT NULL DEFAULT '{}'::jsonb,
  display_order INT NOT NULL DEFAULT 100,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assessment_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES assessment_questions(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT,
  deduction_type TEXT NOT NULL DEFAULT 'percentage' CHECK (deduction_type IN ('percentage', 'fixed')),
  deduction_value NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (deduction_value >= 0),
  display_order INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (question_id, code)
);

-- ----------------------------------------------------------------------------
-- 5. Versioned Pricing Engine & Quotations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pricing_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version_number INT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  effective_from TIMESTAMPTZ,
  effective_to TIMESTAMPTZ,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  activated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  activated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pricing_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pricing_version_id UUID NOT NULL REFERENCES pricing_versions(id) ON DELETE CASCADE,
  brand_id UUID REFERENCES brands(id) ON DELETE CASCADE,
  model_id UUID REFERENCES device_models(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES device_variants(id) ON DELETE CASCADE,
  question_id UUID REFERENCES assessment_questions(id) ON DELETE CASCADE,
  option_id UUID REFERENCES assessment_options(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('base_override', 'condition_deduction', 'damage_deduction', 'functional_deduction', 'accessory_bonus')),
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('fixed', 'percentage')),
  adjustment_value NUMERIC(12,2) NOT NULL,
  priority INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_reference TEXT NOT NULL UNIQUE,
  customer_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  pricing_version_id UUID NOT NULL REFERENCES pricing_versions(id) ON DELETE RESTRICT,
  model_id UUID NOT NULL REFERENCES device_models(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES device_variants(id) ON DELETE RESTRICT,
  quote_type TEXT NOT NULL DEFAULT 'ESTIMATE' CHECK (quote_type IN ('ESTIMATE', 'FINAL_OFFER')),
  base_price NUMERIC(12,2) NOT NULL CHECK (base_price >= 0),
  total_deductions NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (total_deductions >= 0),
  total_additions NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (total_additions >= 0),
  final_amount NUMERIC(12,2) NOT NULL CHECK (final_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  answers_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  question_id UUID REFERENCES assessment_questions(id) ON DELETE SET NULL,
  option_id UUID REFERENCES assessment_options(id) ON DELETE SET NULL,
  rule_id UUID REFERENCES pricing_rules(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('fixed', 'percentage')),
  adjustment_amount NUMERIC(12,2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. Orders, Assessments & Immutable Lifecycle History
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_reference TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  model_id UUID NOT NULL REFERENCES device_models(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES device_variants(id) ON DELETE RESTRICT,
  initial_quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE RESTRICT,
  final_quotation_id UUID REFERENCES quotations(id) ON DELETE RESTRICT,
  status order_status_enum NOT NULL DEFAULT 'REQUESTED',
  estimated_price NUMERIC(12,2) NOT NULL CHECK (estimated_price >= 0),
  final_offer_price NUMERIC(12,2) CHECK (final_offer_price >= 0),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT,
  district_id UUID NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  city_id UUID NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
  pincode_id UUID NOT NULL REFERENCES pincodes(id) ON DELETE RESTRICT,
  address_snapshot JSONB NOT NULL,
  pickup_date DATE NOT NULL,
  pickup_slot_id UUID REFERENCES pickup_slots(id) ON DELETE SET NULL,
  pickup_slot_label TEXT NOT NULL,
  imei_hash TEXT,
  imei_last4 CHAR(4),
  offer_responded_at TIMESTAMPTZ,
  offer_rejection_reason TEXT,
  cancellation_reason TEXT,
  internal_notes TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES assessment_questions(id) ON DELETE RESTRICT,
  option_id UUID REFERENCES assessment_options(id) ON DELETE RESTRICT,
  answer_value TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'customer' CHECK (source IN ('customer', 'inspector')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, question_id, source)
);

CREATE TABLE IF NOT EXISTS order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status order_status_enum,
  to_status order_status_enum NOT NULL,
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. Pickups & Physical Inspections
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pickup_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  assigned_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  district_id UUID NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  city_id UUID NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
  scheduled_date DATE NOT NULL,
  slot_label TEXT NOT NULL,
  status pickup_status_enum NOT NULL DEFAULT 'ASSIGNED',
  failure_reason TEXT,
  rescheduled_count INT NOT NULL DEFAULT 0,
  picked_up_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pickup_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pickup_assignment_id UUID NOT NULL REFERENCES pickup_assignments(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  notes TEXT,
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inspections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  inspector_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  status inspection_status_enum NOT NULL DEFAULT 'PENDING',
  display_condition TEXT,
  body_condition TEXT,
  battery_health_pct INT CHECK (battery_health_pct BETWEEN 0 AND 100),
  functionality_findings JSONB NOT NULL DEFAULT '{}'::jsonb,
  imei_verified BOOLEAN NOT NULL DEFAULT FALSE,
  imei_hash TEXT,
  imei_last4 CHAR(4),
  repair_history_notes TEXT,
  water_damage_detected BOOLEAN NOT NULL DEFAULT FALSE,
  internal_remarks TEXT,
  generated_quotation_id UUID REFERENCES quotations(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inspection_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_id UUID NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'inspection-evidence',
  storage_path TEXT NOT NULL,
  photo_type TEXT NOT NULL CHECK (photo_type IN ('front', 'back', 'screen_on', 'imei', 'damage', 'id_proof', 'other')),
  uploaded_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 8. Payments, Inventory & Expenses
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  method TEXT NOT NULL CHECK (method IN ('UPI', 'IMPS', 'NEFT', 'BANK_TRANSFER')),
  beneficiary_name TEXT NOT NULL,
  beneficiary_masked_account TEXT,
  status payment_status_enum NOT NULL DEFAULT 'PENDING',
  gateway_provider TEXT,
  gateway_payout_id TEXT UNIQUE,
  gateway_reference TEXT,
  webhook_verified_at TIMESTAMPTZ,
  failure_reason TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  initiated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  verified_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate successful payouts for the same order
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_single_successful_payout
  ON payments (order_id)
  WHERE status IN ('PROCESSING', 'VERIFIED', 'PAID');

CREATE TABLE IF NOT EXISTS inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_code TEXT NOT NULL UNIQUE,
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  model_id UUID NOT NULL REFERENCES device_models(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES device_variants(id) ON DELETE RESTRICT,
  imei_hash TEXT,
  imei_last4 CHAR(4),
  acquired_price NUMERIC(12,2) NOT NULL CHECK (acquired_price >= 0),
  refurbishment_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (refurbishment_cost >= 0),
  condition_grade TEXT NOT NULL CHECK (condition_grade IN ('A+', 'A', 'B', 'C', 'D', 'PARTS')),
  storage_location TEXT,
  status inventory_status_enum NOT NULL DEFAULT 'ACQUIRED',
  notes TEXT,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id UUID REFERENCES inventory(id) ON DELETE SET NULL,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  district_id UUID REFERENCES districts(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('repair', 'refurbishment', 'logistics', 'packaging', 'operations', 'other')),
  description TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  incurred_on DATE NOT NULL DEFAULT CURRENT_DATE,
  receipt_storage_path TEXT,
  recorded_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 9. Support, Notifications, CMS, Audit Logs & Settings
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES profiles(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status ticket_status_enum NOT NULL DEFAULT 'OPEN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  is_internal BOOLEAN NOT NULL DEFAULT FALSE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email', 'sms', 'whatsapp')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'read')),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS banners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  subtitle TEXT,
  cta_label TEXT,
  cta_href TEXT,
  image_url TEXT,
  placement TEXT NOT NULL DEFAULT 'home_hero',
  display_order INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS faqs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL DEFAULT 'general',
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  display_order INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  before_state JSONB,
  after_state JSONB,
  ip_address INET,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  description TEXT,
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  response_status INT,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE TABLE IF NOT EXISTS otp_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'pickup_booking',
  code_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- Performance Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_device_models_brand_active ON device_models(brand_id, is_active) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_device_variants_model_active ON device_variants(model_id, is_active) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pincodes_district_serviceable ON pincodes(district_id, is_serviceable);
CREATE INDEX IF NOT EXISTS idx_pincodes_code ON pincodes(code);
CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_district_city ON orders(district_id, city_id);
CREATE INDEX IF NOT EXISTS idx_orders_pickup_date ON orders(pickup_date);
CREATE INDEX IF NOT EXISTS idx_order_status_history_order ON order_status_history(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pickup_assignments_agent ON pickup_assignments(agent_id, status, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_inspections_inspector ON inspections(inspector_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_status ON inventory(status, acquired_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_customer ON support_tickets(customer_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_phone_created ON otp_verifications(phone, created_at DESC);
