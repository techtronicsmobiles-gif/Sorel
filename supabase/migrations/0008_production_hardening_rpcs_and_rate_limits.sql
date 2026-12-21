-- ============================================================================
-- SOREĽ Platform - Migration 0008: Production Hardening
-- 1. Distributed PostgreSQL sliding-window rate limiter (serverless-safe)
-- 2. Atomic transactional booking creation RPC with slot capacity locking
-- 3. Database-side Admin Dashboard aggregation RPC (eliminates full-table scans)
-- 4. Additional operational indexes & safe RLS/grants
-- Forward-only, non-destructive. Does NOT delete existing customer or order rows.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Distributed Rate Limiting Table & Atomic RPC (Server-only; RLS enabled)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_limits (
  key TEXT PRIMARY KEY,
  count INT NOT NULL DEFAULT 1,
  reset_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
-- No anon/authenticated policies: strictly server-side via service_role

CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON public.rate_limits (reset_at);

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_key TEXT,
  p_limit INT,
  p_window_seconds INT
)
RETURNS TABLE (allowed BOOLEAN, remaining INT, reset_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_reset TIMESTAMPTZ := v_now + make_interval(secs => GREATEST(1, p_window_seconds));
  v_count INT;
  v_stored_reset TIMESTAMPTZ;
BEGIN
  INSERT INTO public.rate_limits (key, count, reset_at, updated_at)
  VALUES (p_key, 1, v_reset, v_now)
  ON CONFLICT (key) DO UPDATE
  SET
    count = CASE
      WHEN public.rate_limits.reset_at <= v_now THEN 1
      ELSE public.rate_limits.count + 1
    END,
    reset_at = CASE
      WHEN public.rate_limits.reset_at <= v_now THEN v_reset
      ELSE public.rate_limits.reset_at
    END,
    updated_at = v_now
  RETURNING public.rate_limits.count, public.rate_limits.reset_at
  INTO v_count, v_stored_reset;

  RETURN QUERY
  SELECT
    (v_count <= p_limit) AS allowed,
    GREATEST(0, p_limit - v_count) AS remaining,
    v_stored_reset AS reset_at;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Atomic Transactional Booking Creation RPC (with Slot Capacity Lock)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_booking_atomic(
  p_order_reference TEXT,
  p_customer_id UUID,
  p_model_id UUID,
  p_variant_id UUID,
  p_quotation_id UUID,
  p_estimated_price NUMERIC(12,2),
  p_brand_name TEXT,
  p_model_name TEXT,
  p_variant_label TEXT,
  p_district_id UUID,
  p_district_name TEXT,
  p_city_id UUID,
  p_city_name TEXT,
  p_pincode_id UUID,
  p_pincode TEXT,
  p_answers_snapshot JSONB,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_customer_email TEXT,
  p_address_snapshot JSONB,
  p_pickup_date DATE,
  p_pickup_slot_id UUID,
  p_pickup_slot_label TEXT,
  p_idempotency_key TEXT,
  p_assessments JSONB DEFAULT '[]'::jsonb
)
RETURNS TABLE (order_id UUID, order_reference TEXT, duplicate_prevented BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing RECORD;
  v_max_bookings INT;
  v_booked_count INT;
  v_order_id UUID;
  v_item JSONB;
BEGIN
  -- 1. Idempotency lock & check
  PERFORM pg_advisory_xact_lock(hashtext('idemp:' || COALESCE(p_idempotency_key, '')));

  SELECT o.id, o.order_reference, o.customer_id
  INTO v_existing
  FROM public.orders o
  WHERE o.idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.customer_id <> p_customer_id THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
    END IF;
    RETURN QUERY SELECT v_existing.id, v_existing.order_reference, TRUE;
    RETURN;
  END IF;

  -- 2. Serialize concurrent bookings for the same (pickup_date, pickup_slot_id)
  PERFORM pg_advisory_xact_lock(
    hashtext('slot:' || p_pickup_date::TEXT || ':' || COALESCE(p_pickup_slot_id::TEXT, 'none'))
  );

  SELECT ps.max_bookings
  INTO v_max_bookings
  FROM public.pickup_slots ps
  WHERE ps.id = p_pickup_slot_id
    AND ps.is_active = TRUE;

  IF v_max_bookings IS NULL THEN
    RAISE EXCEPTION 'SLOT_UNAVAILABLE';
  END IF;

  SELECT COUNT(*)::INT
  INTO v_booked_count
  FROM public.orders o
  WHERE o.pickup_date = p_pickup_date
    AND o.pickup_slot_id = p_pickup_slot_id
    AND o.status NOT IN ('CANCELLED', 'OFFER_REJECTED');

  IF v_booked_count >= v_max_bookings THEN
    RAISE EXCEPTION 'SLOT_FULL';
  END IF;

  -- 3. Insert order
  INSERT INTO public.orders (
    order_reference,
    customer_id,
    model_id,
    variant_id,
    initial_quotation_id,
    status,
    estimated_price,
    customer_offer_response,
    brand_name_snapshot,
    model_name_snapshot,
    variant_label_snapshot,
    district_name_snapshot,
    city_name_snapshot,
    pincode_snapshot,
    assessment_answers_snapshot,
    customer_name,
    customer_phone,
    customer_email,
    district_id,
    city_id,
    pincode_id,
    address_snapshot,
    pickup_date,
    pickup_slot_id,
    pickup_slot_label,
    idempotency_key
  ) VALUES (
    p_order_reference,
    p_customer_id,
    p_model_id,
    p_variant_id,
    p_quotation_id,
    'NEW_BOOKING',
    p_estimated_price,
    'PENDING',
    p_brand_name,
    p_model_name,
    p_variant_label,
    p_district_name,
    p_city_name,
    p_pincode,
    COALESCE(p_answers_snapshot, '{}'::jsonb),
    p_customer_name,
    p_customer_phone,
    p_customer_email,
    p_district_id,
    p_city_id,
    p_pincode_id,
    p_address_snapshot,
    p_pickup_date,
    p_pickup_slot_id,
    p_pickup_slot_label,
    p_idempotency_key
  )
  RETURNING id INTO v_order_id;

  -- 4. Bind quotation to customer if unassigned
  UPDATE public.quotations
  SET customer_id = p_customer_id
  WHERE id = p_quotation_id
    AND customer_id IS NULL;

  -- 5. Insert normalized order assessments (if supplied)
  IF jsonb_typeof(p_assessments) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_assessments) LOOP
      INSERT INTO public.order_assessments (order_id, question_id, option_id, answer_value, source)
      VALUES (
        v_order_id,
        (v_item->>'question_id')::UUID,
        NULLIF(v_item->>'option_id', '')::UUID,
        COALESCE(v_item->>'answer_value', ''),
        COALESCE(v_item->>'source', 'customer')
      )
      ON CONFLICT (order_id, question_id, source) DO NOTHING;
    END LOOP;
  END IF;

  -- 6. Insert initial immutable status history entry
  INSERT INTO public.order_status_history (
    order_id,
    from_status,
    to_status,
    actor_id,
    actor_role,
    reason
  ) VALUES (
    v_order_id,
    NULL,
    'NEW_BOOKING',
    p_customer_id,
    'customer',
    'Customer submitted phone-selling booking'
  );

  RETURN QUERY SELECT v_order_id, p_order_reference, FALSE;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Database-Side Admin Dashboard Aggregation RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_summary(
  p_from TIMESTAMPTZ DEFAULT NULL,
  p_to TIMESTAMPTZ DEFAULT NULL,
  p_district_ids UUID[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_kpis JSONB;
  v_daily JSONB;
  v_status JSONB;
  v_districts JSONB;
  v_brands JSONB;
  v_models JSONB;
  v_recent JSONB;
  v_alerts JSONB := '[]'::jsonb;
  v_new_count INT;
  v_pend_insp INT;
  v_pend_pay INT;
BEGIN
  WITH filtered_orders AS (
    SELECT *
    FROM public.orders o
    WHERE (p_from IS NULL OR o.created_at >= p_from)
      AND (p_to IS NULL OR o.created_at <= p_to)
      AND (p_district_ids IS NULL OR o.district_id = ANY(p_district_ids))
  ),
  paid_payments AS (
    SELECT p.order_id, p.amount
    FROM public.payments p
    JOIN filtered_orders fo ON fo.id = p.order_id
    WHERE p.status = 'PAID'
  )
  SELECT
    jsonb_build_object(
      'totalBookings', COUNT(*),
      'todaysBookings', COUNT(*) FILTER (WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::DATE = v_today),
      'pendingBookings', COUNT(*) FILTER (WHERE status IN ('NEW_BOOKING', 'REQUESTED')),
      'confirmedBookings', COUNT(*) FILTER (WHERE status IN ('VISIT_PENDING', 'CONFIRMED')),
      'scheduledPickups', COUNT(*) FILTER (WHERE status IN ('VISIT_SCHEDULED', 'PICKUP_ASSIGNED', 'PICKUP_SCHEDULED')),
      'completedPickups', COUNT(*) FILTER (WHERE status IN ('VISITED', 'PICKED_UP', 'INSPECTION_COMPLETED', 'OFFER_SENT', 'OFFER_ACCEPTED', 'PAYMENT_PENDING', 'PAYMENT_COMPLETED', 'PURCHASE_COMPLETED', 'COMPLETED')),
      'pendingInspections', COUNT(*) FILTER (WHERE status IN ('VISITED', 'PICKED_UP', 'INSPECTION_PENDING')),
      'completedOrders', COUNT(*) FILTER (WHERE status IN ('PURCHASE_COMPLETED', 'COMPLETED')),
      'cancelledOrders', COUNT(*) FILTER (WHERE status IN ('CANCELLED', 'OFFER_REJECTED')),
      'pendingPayouts', COUNT(*) FILTER (WHERE status IN ('PAYMENT_PENDING', 'OFFER_ACCEPTED')),
      'completedPayouts', (SELECT COUNT(*) FROM paid_payments),
      'totalExpenditure', COALESCE((SELECT ROUND(SUM(amount), 2) FROM paid_payments), 0),
      'activePincodes', (SELECT COUNT(*) FROM public.pincodes WHERE is_serviceable = TRUE),
      'activeBrands', (SELECT COUNT(*) FROM public.brands WHERE is_active = TRUE AND deleted_at IS NULL),
      'activeModels', (SELECT COUNT(*) FROM public.device_models WHERE is_active = TRUE AND deleted_at IS NULL),
      'activeVariants', (SELECT COUNT(*) FROM public.device_variants WHERE is_active = TRUE AND deleted_at IS NULL)
    ),
    COUNT(*) FILTER (WHERE status IN ('NEW_BOOKING', 'REQUESTED'))::INT,
    COUNT(*) FILTER (WHERE status IN ('VISITED', 'PICKED_UP', 'INSPECTION_PENDING'))::INT,
    COUNT(*) FILTER (WHERE status IN ('PAYMENT_PENDING', 'OFFER_ACCEPTED'))::INT
  INTO v_kpis, v_new_count, v_pend_insp, v_pend_pay
  FROM filtered_orders;

  WITH filtered_orders AS (
    SELECT *
    FROM public.orders o
    WHERE (p_from IS NULL OR o.created_at >= p_from)
      AND (p_to IS NULL OR o.created_at <= p_to)
      AND (p_district_ids IS NULL OR o.district_id = ANY(p_district_ids))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('label', to_char(day, 'MM-DD'), 'value', cnt) ORDER BY day), '[]'::jsonb)
  INTO v_daily
  FROM (
    SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::DATE AS day, COUNT(*)::INT AS cnt
    FROM filtered_orders
    GROUP BY 1
    ORDER BY 1 DESC
    LIMIT 14
  ) d;

  WITH filtered_orders AS (
    SELECT status
    FROM public.orders o
    WHERE (p_from IS NULL OR o.created_at >= p_from)
      AND (p_to IS NULL OR o.created_at <= p_to)
      AND (p_district_ids IS NULL OR o.district_id = ANY(p_district_ids))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('label', status::TEXT, 'value', cnt)), '[]'::jsonb)
  INTO v_status
  FROM (SELECT status, COUNT(*)::INT AS cnt FROM filtered_orders GROUP BY status) s;

  WITH filtered_orders AS (
    SELECT district_name_snapshot, status, actual_purchase_price, final_offer_price
    FROM public.orders o
    WHERE (p_from IS NULL OR o.created_at >= p_from)
      AND (p_to IS NULL OR o.created_at <= p_to)
      AND (p_district_ids IS NULL OR o.district_id = ANY(p_district_ids))
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('label', dname, 'value', cnt, 'completed', comp, 'spent', spent) ORDER BY cnt DESC), '[]'::jsonb)
  INTO v_districts
  FROM (
    SELECT
      COALESCE(NULLIF(district_name_snapshot, ''), 'Unassigned') AS dname,
      COUNT(*)::INT AS cnt,
      COUNT(*) FILTER (WHERE status IN ('PURCHASE_COMPLETED', 'COMPLETED'))::INT AS comp,
      COALESCE(SUM(COALESCE(actual_purchase_price, final_offer_price, 0)) FILTER (WHERE status IN ('PURCHASE_COMPLETED', 'COMPLETED')), 0) AS spent
    FROM filtered_orders
    GROUP BY 1
  ) dist;

  WITH filtered_orders AS (
    SELECT brand_name_snapshot, model_name_snapshot
    FROM public.orders o
    WHERE (p_from IS NULL OR o.created_at >= p_from)
      AND (p_to IS NULL OR o.created_at <= p_to)
      AND (p_district_ids IS NULL OR o.district_id = ANY(p_district_ids))
  )
  SELECT
    COALESCE((SELECT jsonb_agg(jsonb_build_object('label', bname, 'value', cnt)) FROM (
      SELECT COALESCE(NULLIF(brand_name_snapshot, ''), 'Other') AS bname, COUNT(*)::INT AS cnt
      FROM filtered_orders GROUP BY 1 ORDER BY cnt DESC LIMIT 8
    ) b), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(jsonb_build_object('label', mname, 'value', cnt)) FROM (
      SELECT COALESCE(NULLIF(model_name_snapshot, ''), 'Other') AS mname, COUNT(*)::INT AS cnt
      FROM filtered_orders GROUP BY 1 ORDER BY cnt DESC LIMIT 8
    ) m), '[]'::jsonb)
  INTO v_brands, v_models;

  SELECT COALESCE(jsonb_agg(row_to_json(r)), '[]'::jsonb)
  INTO v_recent
  FROM (
    SELECT
      id, order_reference, customer_name, status, estimated_price,
      actual_purchase_price, brand_name_snapshot, model_name_snapshot,
      district_name_snapshot, city_name_snapshot, created_at
    FROM public.orders o
    WHERE (p_from IS NULL OR o.created_at >= p_from)
      AND (p_to IS NULL OR o.created_at <= p_to)
      AND (p_district_ids IS NULL OR o.district_id = ANY(p_district_ids))
    ORDER BY created_at DESC
    LIMIT 8
  ) r;

  IF v_new_count > 0 THEN
    v_alerts := v_alerts || jsonb_build_object('level', 'info', 'title', v_new_count || ' new booking(s) awaiting confirmation', 'to', '/admin/orders');
  END IF;
  IF v_pend_insp > 0 THEN
    v_alerts := v_alerts || jsonb_build_object('level', 'warning', 'title', v_pend_insp || ' device(s) waiting for inspection', 'to', '/admin/inspections');
  END IF;
  IF v_pend_pay > 0 THEN
    v_alerts := v_alerts || jsonb_build_object('level', 'warning', 'title', v_pend_pay || ' payout(s) pending completion', 'to', '/admin/payments');
  END IF;

  RETURN jsonb_build_object(
    'kpis', v_kpis,
    'charts', jsonb_build_object(
      'dailyTrends', v_daily,
      'statusDistribution', v_status,
      'districtBreakdown', v_districts,
      'topBrands', v_brands,
      'topModels', v_models
    ),
    'alerts', v_alerts,
    'recentBookings', v_recent
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Operational Query Performance Indexes
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_orders_pickup_date_slot_active
  ON public.orders (pickup_date, pickup_slot_id)
  WHERE status NOT IN ('CANCELLED', 'OFFER_REJECTED');

CREATE INDEX IF NOT EXISTS idx_pickup_events_assignment_created
  ON public.pickup_events (pickup_assignment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inspection_photos_order_created
  ON public.inspection_photos (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_updated
  ON public.support_tickets (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned_status
  ON public.support_tickets (assigned_to, status)
  WHERE assigned_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_created
  ON public.support_messages (ticket_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 5. Least-Privilege Grants (Server-role only for internal RPCs & rate_limits)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.rate_limits FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.rate_limits TO service_role;

REVOKE EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(TEXT, INT, INT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.create_booking_atomic(
  TEXT, UUID, UUID, UUID, UUID, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, UUID, TEXT,
  UUID, TEXT, JSONB, TEXT, TEXT, TEXT, JSONB, DATE, UUID, TEXT, TEXT, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_booking_atomic(
  TEXT, UUID, UUID, UUID, UUID, NUMERIC, TEXT, TEXT, TEXT, UUID, TEXT, UUID, TEXT,
  UUID, TEXT, JSONB, TEXT, TEXT, TEXT, JSONB, DATE, UUID, TEXT, TEXT, JSONB
) TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_admin_dashboard_summary(TIMESTAMPTZ, TIMESTAMPTZ, UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_dashboard_summary(TIMESTAMPTZ, TIMESTAMPTZ, UUID[]) TO service_role;
