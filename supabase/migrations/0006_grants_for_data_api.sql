-- ============================================================================
-- SOREĽ Platform - Migration 0006: PostgreSQL Data API Role Grants
-- Ensures PostgREST roles (service_role, authenticated, anon) have the schema
-- and table privileges required to interact with public tables.
-- NOTE: Row Level Security (RLS) remains enabled on EVERY table and strictly
-- controls which rows anon/authenticated callers may read or modify.
-- ============================================================================

-- Schema usage
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Trusted server-side role (SUPABASE_SECRET_KEY / service_role)
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- Future objects created in public
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON FUNCTIONS TO service_role;

-- Authenticated & anonymous roles (row access enforced strictly by RLS policies)
GRANT SELECT ON TABLE
  states, districts, cities, pincodes, pickup_slots,
  brands, device_models, device_variants,
  assessment_questions, assessment_options,
  banners, faqs, admin_settings
TO anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  profiles, addresses, quotations, quotation_items,
  orders, order_assessments, order_status_history,
  offers, inspections, inspection_photos,
  pickup_assignments, pickup_events,
  payments, inventory, expenses,
  support_tickets, support_messages, notifications,
  roles, permissions, role_permissions, user_roles, user_city_assignments,
  pricing_versions, pricing_rules, audit_logs
TO authenticated;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
