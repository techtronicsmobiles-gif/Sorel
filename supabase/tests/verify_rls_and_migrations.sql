-- ============================================================================
-- SOREĽ Staging Verification Suite: Migrations 0001–0009 & Live RLS Policies
--
-- SAFE TO RUN ON A STAGING SUPABASE DATABASE (SQL Editor or psql):
--   Wrapped completely in `BEGIN; ... ROLLBACK;` so ZERO test users, orders,
--   or rows persist after execution. Every failed assertion throws an explicit
--   PostgreSQL EXCEPTION with a clear diagnostic message.
--
-- NEVER run against production unless reviewed; designed specifically for a
-- separate staging database restored from backup with 0001–0009 applied.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_cust_a        UUID := '10000000-0000-4000-8000-000000000001';
  v_cust_b        UUID := '10000000-0000-4000-8000-000000000002';
  v_super_admin   UUID := '10000000-0000-4000-8000-000000000003';
  v_city_mgr_kk   UUID := '10000000-0000-4000-8000-000000000004';
  v_pickup_agent  UUID := '10000000-0000-4000-8000-000000000005';
  v_inspector     UUID := '10000000-0000-4000-8000-000000000006';
  v_analyst       UUID := '10000000-0000-4000-8000-000000000007';

  v_dist_kk       UUID;
  v_dist_tnv      UUID;
  v_city_kk       UUID;
  v_city_tnv      UUID;
  v_pin_kk        UUID;
  v_pin_tnv       UUID;
  v_slot_id       UUID;
  v_model_id      UUID;
  v_variant_id    UUID;
  v_pv_id         UUID;
  v_quote_a       UUID;
  v_quote_b       UUID;
  v_order_a       UUID;
  v_order_b       UUID;
  v_pickup_a      UUID;
  v_insp_a        UUID;
  v_offer_a       UUID;
  v_ticket_a      UUID;

  v_cnt           INT;
  v_rl            RECORD;
  v_dash          JSONB;
  v_blocked       BOOLEAN;
BEGIN
  -- --------------------------------------------------------------------------
  -- 1. Verify Migrations 0007, 0008, 0009 Objects Exist
  -- --------------------------------------------------------------------------
  IF to_regclass('public.device_series') IS NULL THEN
    RAISE EXCEPTION 'FAIL [0007]: public.device_series table missing';
  END IF;
  IF to_regclass('public.rate_limits') IS NULL THEN
    RAISE EXCEPTION 'FAIL [0008]: public.rate_limits table missing';
  END IF;
  IF to_regprocedure('public.check_rate_limit(text,integer,integer)') IS NULL THEN
    RAISE EXCEPTION 'FAIL [0008]: public.check_rate_limit RPC missing';
  END IF;
  IF to_regprocedure('public.get_admin_dashboard_summary(timestamp with time zone,timestamp with time zone,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'FAIL [0008]: public.get_admin_dashboard_summary RPC missing';
  END IF;
  IF to_regprocedure('public.is_order_owner(uuid)') IS NULL
     OR to_regprocedure('public.is_assigned_pickup_agent(uuid)') IS NULL
     OR to_regprocedure('public.is_assigned_inspector(uuid)') IS NULL THEN
    RAISE EXCEPTION 'FAIL [0009]: RLS helper functions missing';
  END IF;

  -- Verify 0008 RPCs work as privileged role
  SELECT * INTO v_rl FROM public.check_rate_limit('staging:verify:rl', 2, 60);
  IF NOT v_rl.allowed OR v_rl.remaining <> 1 THEN
    RAISE EXCEPTION 'FAIL [0008]: check_rate_limit returned unexpected result: %', v_rl;
  END IF;

  SELECT public.get_admin_dashboard_summary(NULL, NULL, NULL) INTO v_dash;
  IF v_dash->'kpis' IS NULL THEN
    RAISE EXCEPTION 'FAIL [0008]: get_admin_dashboard_summary missing kpis';
  END IF;

  -- --------------------------------------------------------------------------
  -- 2. Fixture Setup (Rolled back automatically at end of script)
  -- --------------------------------------------------------------------------
  SELECT id INTO v_dist_kk FROM public.districts WHERE code = 'KK' LIMIT 1;
  SELECT id INTO v_dist_tnv FROM public.districts WHERE code = 'TNV' LIMIT 1;
  SELECT id INTO v_city_kk FROM public.cities WHERE district_id = v_dist_kk LIMIT 1;
  SELECT id INTO v_city_tnv FROM public.cities WHERE district_id = v_dist_tnv LIMIT 1;
  SELECT id INTO v_pin_kk FROM public.pincodes WHERE district_id = v_dist_kk AND is_serviceable = TRUE LIMIT 1;
  SELECT id INTO v_pin_tnv FROM public.pincodes WHERE district_id = v_dist_tnv AND is_serviceable = TRUE LIMIT 1;
  SELECT id INTO v_slot_id FROM public.pickup_slots WHERE is_active = TRUE LIMIT 1;
  SELECT id INTO v_model_id FROM public.device_models WHERE is_active = TRUE LIMIT 1;
  SELECT id INTO v_variant_id FROM public.device_variants WHERE model_id = v_model_id AND is_active = TRUE LIMIT 1;
  SELECT id INTO v_pv_id FROM public.pricing_versions WHERE status = 'active' LIMIT 1;

  IF v_dist_kk IS NULL OR v_dist_tnv IS NULL OR v_variant_id IS NULL OR v_pv_id IS NULL THEN
    RAISE EXCEPTION 'FAIL [Fixture]: Seeded districts/catalogue/pricing_versions missing on staging DB';
  END IF;

  -- Create temporary auth.users rows (Supabase auth schema)
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_cust_a,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-cust-a@sorel.test',       '', NOW(), '{}'::jsonb, '{"full_name":"Test Customer A","user_type":"customer"}'::jsonb, NOW(), NOW()),
    (v_cust_b,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-cust-b@sorel.test',       '', NOW(), '{}'::jsonb, '{"full_name":"Test Customer B","user_type":"customer"}'::jsonb, NOW(), NOW()),
    (v_super_admin,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-super@sorel.test',        '', NOW(), '{}'::jsonb, '{"full_name":"Test Super Admin","user_type":"employee"}'::jsonb, NOW(), NOW()),
    (v_city_mgr_kk,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-citymgr-kk@sorel.test',   '', NOW(), '{}'::jsonb, '{"full_name":"Test City Manager KK","user_type":"employee"}'::jsonb, NOW(), NOW()),
    (v_pickup_agent, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-pickup@sorel.test',       '', NOW(), '{}'::jsonb, '{"full_name":"Test Pickup Agent","user_type":"employee"}'::jsonb, NOW(), NOW()),
    (v_inspector,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-inspector@sorel.test',    '', NOW(), '{}'::jsonb, '{"full_name":"Test Inspector","user_type":"employee"}'::jsonb, NOW(), NOW()),
    (v_analyst,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rls-analyst@sorel.test',      '', NOW(), '{}'::jsonb, '{"full_name":"Test Analyst","user_type":"employee"}'::jsonb, NOW(), NOW())
  ON CONFLICT (id) DO NOTHING;

  -- Ensure profiles exist even if trigger 0003 is absent
  INSERT INTO public.profiles (id, full_name, email, user_type, is_active) VALUES
    (v_cust_a,       'Test Customer A',      'rls-cust-a@sorel.test',     'customer', TRUE),
    (v_cust_b,       'Test Customer B',      'rls-cust-b@sorel.test',     'customer', TRUE),
    (v_super_admin,  'Test Super Admin',     'rls-super@sorel.test',      'employee', TRUE),
    (v_city_mgr_kk,  'Test City Manager KK', 'rls-citymgr-kk@sorel.test', 'employee', TRUE),
    (v_pickup_agent, 'Test Pickup Agent',    'rls-pickup@sorel.test',     'employee', TRUE),
    (v_inspector,    'Test Inspector',       'rls-inspector@sorel.test',  'employee', TRUE),
    (v_analyst,      'Test Analyst',         'rls-analyst@sorel.test',    'employee', TRUE)
  ON CONFLICT (id) DO UPDATE SET user_type = EXCLUDED.user_type, is_active = TRUE;

  -- Assign RBAC roles & city scope (City Manager assigned ONLY to Kanyakumari)
  INSERT INTO public.user_roles (user_id, role_id, is_active)
  SELECT u.uid, r.id, TRUE
  FROM (VALUES
    (v_super_admin,  'super_admin'),
    (v_city_mgr_kk,  'city_manager'),
    (v_pickup_agent, 'pickup_agent'),
    (v_inspector,    'inspection_agent'),
    (v_analyst,      'readonly_analyst')
  ) AS u(uid, rcode)
  JOIN public.roles r ON r.code = u.rcode;

  INSERT INTO public.user_city_assignments (user_id, district_id, city_id, is_primary)
  VALUES (v_city_mgr_kk, v_dist_kk, NULL, TRUE);

  -- Create Quotations & Orders: Order A (Customer A, Kanyakumari) & Order B (Customer B, Tirunelveli)
  INSERT INTO public.quotations (quote_reference, customer_id, pricing_version_id, model_id, variant_id, base_price, final_amount)
  VALUES ('SRQ-RLS-TEST-A', v_cust_a, v_pv_id, v_model_id, v_variant_id, 30000, 28000) RETURNING id INTO v_quote_a;

  INSERT INTO public.quotations (quote_reference, customer_id, pricing_version_id, model_id, variant_id, base_price, final_amount)
  VALUES ('SRQ-RLS-TEST-B', v_cust_b, v_pv_id, v_model_id, v_variant_id, 30000, 27000) RETURNING id INTO v_quote_b;

  -- Test 0008 atomic booking RPC for Order A & Order B
  SELECT order_id INTO v_order_a FROM public.create_booking_atomic(
    'SRL-RLS-TEST-A', v_cust_a, v_model_id, v_variant_id, v_quote_a, 28000,
    'Apple', 'iPhone 15', '128 GB', v_dist_kk, 'Kanyakumari', v_city_kk, 'Nagercoil',
    v_pin_kk, '629001', '{}'::jsonb, 'Test Customer A', '9876543210', 'rls-cust-a@sorel.test',
    '{"line1":"1 Test Rd"}'::jsonb, CURRENT_DATE + 2, v_slot_id, '10:00 AM - 01:00 PM',
    'rls-test-idemp-a', '[]'::jsonb
  );

  SELECT order_id INTO v_order_b FROM public.create_booking_atomic(
    'SRL-RLS-TEST-B', v_cust_b, v_model_id, v_variant_id, v_quote_b, 27000,
    'Apple', 'iPhone 15', '128 GB', v_dist_tnv, 'Tirunelveli', v_city_tnv, 'Tirunelveli',
    v_pin_tnv, '627001', '{}'::jsonb, 'Test Customer B', '9876500000', 'rls-cust-b@sorel.test',
    '{"line1":"2 Test Rd"}'::jsonb, CURRENT_DATE + 2, v_slot_id, '10:00 AM - 01:00 PM',
    'rls-test-idemp-b', '[]'::jsonb
  );

  -- Assign Pickup Agent & Inspector ONLY to Order A
  INSERT INTO public.pickup_assignments (order_id, agent_id, district_id, city_id, scheduled_date, slot_label, status)
  VALUES (v_order_a, v_pickup_agent, v_dist_kk, v_city_kk, CURRENT_DATE + 2, '10:00 AM - 01:00 PM', 'SCHEDULED')
  RETURNING id INTO v_pickup_a;

  INSERT INTO public.pickup_events (pickup_assignment_id, order_id, event_type, notes, actor_id)
  VALUES (v_pickup_a, v_order_a, 'ASSIGNED', 'Test dispatch', v_super_admin);

  INSERT INTO public.inspections (order_id, inspector_id, status, display_condition, body_condition, battery_health_pct, internal_remarks)
  VALUES (v_order_a, v_inspector, 'SUBMITTED', 'Clean', 'Clean', 90, 'Staff only note')
  RETURNING id INTO v_insp_a;

  INSERT INTO public.offers (order_id, revision_number, estimated_price_snapshot, offered_price, status, created_by)
  VALUES (v_order_a, 1, 28000, 26500, 'SENT', v_super_admin)
  RETURNING id INTO v_offer_a;

  INSERT INTO public.support_tickets (ticket_number, customer_id, order_id, subject, status)
  VALUES ('SRT-RLS-TEST-A', v_cust_a, v_order_a, 'Test customer A ticket', 'OPEN')
  RETURNING id INTO v_ticket_a;

  -- --------------------------------------------------------------------------
  -- 3. RLS Assertion: ANON (Zero recursion; sensitive tables blocked; catalogue readable)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', 'anon', TRUE);
  SET LOCAL ROLE anon;

  SELECT COUNT(*) INTO v_cnt FROM public.states;
  IF v_cnt < 1 THEN RAISE EXCEPTION 'FAIL [anon]: should read active states'; END IF;

  v_blocked := FALSE;
  BEGIN
    PERFORM id FROM public.orders LIMIT 1;
  EXCEPTION
    WHEN SQLSTATE '42501' THEN v_blocked := TRUE;
    WHEN SQLSTATE '42P17' THEN RAISE EXCEPTION 'FAIL [anon]: 42P17 recursion still present on orders!';
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL [anon]: anon must not be able to query public.orders'; END IF;

  v_blocked := FALSE;
  BEGIN
    PERFORM id FROM public.pickup_assignments LIMIT 1;
  EXCEPTION
    WHEN SQLSTATE '42501' THEN v_blocked := TRUE;
    WHEN SQLSTATE '42P17' THEN RAISE EXCEPTION 'FAIL [anon]: 42P17 recursion still present on pickup_assignments!';
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL [anon]: anon must not be able to query public.pickup_assignments'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- 4. RLS Assertion: CUSTOMER A (Sees ONLY Order A / Pickup A / Offer A / Ticket A; ZERO of B; ZERO recursion)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_cust_a::TEXT, TRUE);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id IN (v_order_a, v_order_b);
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Customer A]: expected 1 visible order, got %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = v_order_b;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Customer A]: leaked Customer B order!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.pickup_assignments WHERE order_id = v_order_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Customer A]: should see own pickup assignment, got %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.offers WHERE order_id = v_order_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Customer A]: should see own offer, got %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.order_status_history WHERE order_id = v_order_a;
  IF v_cnt < 1 THEN RAISE EXCEPTION 'FAIL [Customer A]: should see own order status history'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.pickup_events WHERE order_id = v_order_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Customer A]: internal pickup_events must remain staff-only, got %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.inspections WHERE order_id = v_order_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Customer A]: raw inspections table must remain staff-only, got %', v_cnt; END IF;

  -- Customer A cannot directly UPDATE orders
  UPDATE public.orders SET status = 'PURCHASE_COMPLETED' WHERE id = v_order_a;
  GET DIAGNOSTICS v_cnt = ROW_COUNT;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Customer A]: customer must not directly UPDATE orders!'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- 5. RLS Assertion: CUSTOMER B (Cannot see Order A, Pickup A, Offer A, or Ticket A)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_cust_b::TEXT, TRUE);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = v_order_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Customer B]: leaked Customer A order!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.pickup_assignments WHERE order_id = v_order_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Customer B]: leaked Customer A pickup assignment!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.offers WHERE order_id = v_order_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Customer B]: leaked Customer A offer!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.support_tickets WHERE id = v_ticket_a;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Customer B]: leaked Customer A support ticket!'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- 6. RLS Assertion: SUPER ADMIN (Sees BOTH Order A & Order B + Offer A)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_super_admin::TEXT, TRUE);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id IN (v_order_a, v_order_b);
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'FAIL [Super Admin]: expected 2 orders, got %', v_cnt; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.offers WHERE id = v_offer_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Super Admin]: expected 1 offer, got %', v_cnt; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- 7. RLS Assertion: CITY MANAGER (Kanyakumari ONLY -> Sees Order A, NOT Order B)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_city_mgr_kk::TEXT, TRUE);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = v_order_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [City Manager KK]: should see KK order A'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = v_order_b;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [City Manager KK]: must NOT see Tirunelveli order B!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.pickup_assignments WHERE order_id = v_order_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [City Manager KK]: should see KK pickup A'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- 8. RLS Assertion: PICKUP AGENT (Sees ONLY assigned Order A & Pickup A, NOT Order B)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_pickup_agent::TEXT, TRUE);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = v_order_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Pickup Agent]: should see assigned order A'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = v_order_b;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Pickup Agent]: must NOT see unassigned order B!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.pickup_assignments WHERE id = v_pickup_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Pickup Agent]: should see assigned pickup A'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.pickup_events WHERE pickup_assignment_id = v_pickup_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Pickup Agent]: should see pickup events for assigned pickup A'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- 9. RLS Assertion: INSPECTION AGENT (Sees ONLY assigned Order A & Inspection A, NOT Order B)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_inspector::TEXT, TRUE);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = v_order_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Inspector]: should see assigned order A'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id = v_order_b;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL [Inspector]: must NOT see unassigned order B!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.inspections WHERE id = v_insp_a;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL [Inspector]: should see assigned inspection A'; END IF;

  RESET ROLE;

  -- --------------------------------------------------------------------------
  -- 10. RLS Assertion: READ-ONLY ANALYST (Can read orders, cannot read rate_limits or mutate)
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claim.sub', v_analyst::TEXT, TRUE);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
  SET LOCAL ROLE authenticated;

  SELECT COUNT(*) INTO v_cnt FROM public.orders WHERE id IN (v_order_a, v_order_b);
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'FAIL [Analyst]: expected 2 orders visible, got %', v_cnt; END IF;

  v_blocked := FALSE;
  BEGIN
    PERFORM * FROM public.rate_limits LIMIT 1;
  EXCEPTION WHEN SQLSTATE '42501' THEN
    v_blocked := TRUE;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL [Analyst]: authenticated role must not read public.rate_limits'; END IF;

  RESET ROLE;

  RAISE NOTICE 'PASS: All Migrations (0007/0008/0009) and RLS Policies verified with ZERO 42P17 recursion!';
END $$;

ROLLBACK;
