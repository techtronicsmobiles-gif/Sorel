-- ============================================================================
-- SOREĽ Platform - Migration 0009: Fix 42P17 Infinite RLS Recursion Between
-- `orders` and `pickup_assignments` (and dependent order/offer/pickup policies)
--
-- ROOT CAUSE:
--   In 0002_rls_and_rbac.sql:
--     * `orders_select_policy` queried `pickup_assignments` (to allow assigned
--       pickup agents to read their assigned orders).
--     * `pickups_select_policy` queried `orders` (to allow customers to read
--       their own order's pickup assignment).
--   PostgreSQL expands RLS policies on referenced tables at query-rewrite time,
--   producing: orders -> pickup_assignments -> orders -> ERROR 42P17
--   ("infinite recursion detected in policy for relation ...").
--   Every table whose RLS policy queried `orders` or `pickup_assignments`
--   (including `offers`, `order_assessments`, `order_status_history`, and
--   `pickup_events`) also triggered 42P17.
--
-- FIX:
--   Introduce narrow, read-only, boolean-only SECURITY DEFINER helpers with a
--   pinned `search_path = public, pg_temp` and explicit `auth.uid() IS NOT NULL`
--   short-circuiting. Revoke execution from PUBLIC/anon and scope sensitive
--   order/pickup/offer policies explicitly to `TO authenticated`.
--
-- SAFETY:
--   Forward-only, idempotent, zero schema deletions, zero data modifications.
--   Prerequisites: 0001_initial_schema.sql and 0002_rls_and_rbac.sql.
--   (Supports databases both with and without 0005_simple_offers_and_lifecycle.sql.)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Narrow SECURITY DEFINER Boolean Helpers (Break Mutual RLS Expansion)
--    Each function returns ONLY a boolean for the current caller (`auth.uid()`)
--    and never accepts an arbitrary user UUID or returns row contents.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_order_owner(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = p_order_id
        AND o.customer_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_pickup_agent(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.pickup_assignments pa
      WHERE pa.order_id = p_order_id
        AND pa.agent_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_inspector(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.inspections ins
      WHERE ins.order_id = p_order_id
        AND ins.inspector_id = auth.uid()
    );
$$;

-- Restrict helper execution strictly to authenticated users & service_role
REVOKE ALL ON FUNCTION public.is_order_owner(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_order_owner(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_assigned_pickup_agent(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_assigned_pickup_agent(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_assigned_inspector(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_assigned_inspector(UUID) TO authenticated, service_role;

-- Harden existing 0002 helper search_path to include pg_temp safely (idempotent)
ALTER FUNCTION public.current_user_roles() SET search_path = public, pg_temp;
ALTER FUNCTION public.has_role(TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION public.has_permission(TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION public.is_employee() SET search_path = public, pg_temp;
ALTER FUNCTION public.can_access_city(UUID, UUID) SET search_path = public, pg_temp;

-- ----------------------------------------------------------------------------
-- 2. Replace Recursive Policies While Preserving Exact Access Rules
-- ----------------------------------------------------------------------------

-- 2a. `orders`: customer owner, city-scoped staff with orders.view, assigned pickup agent, or assigned inspector
DROP POLICY IF EXISTS "orders_select_policy" ON public.orders;
CREATE POLICY "orders_select_policy"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (
    customer_id = auth.uid()
    OR (
      public.has_permission('orders.view')
      AND public.can_access_city(district_id, city_id)
    )
    OR public.is_assigned_pickup_agent(id)
    OR public.is_assigned_inspector(id)
  );

-- 2b. `pickup_assignments`: assigned agent, city-scoped staff with pickups.view, or order owner
DROP POLICY IF EXISTS "pickups_select_policy" ON public.pickup_assignments;
CREATE POLICY "pickups_select_policy"
  ON public.pickup_assignments
  FOR SELECT
  TO authenticated
  USING (
    agent_id = auth.uid()
    OR (
      public.has_permission('pickups.view')
      AND public.can_access_city(district_id, city_id)
    )
    OR public.is_order_owner(order_id)
  );

-- 2c. `pickup_events`: assigned agent or city-scoped staff with pickups.view (staff-only preserved)
DROP POLICY IF EXISTS "pickup_events_select_policy" ON public.pickup_events;
CREATE POLICY "pickup_events_select_policy"
  ON public.pickup_events
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.pickup_assignments pa
      WHERE pa.id = pickup_events.pickup_assignment_id
        AND (
          pa.agent_id = auth.uid()
          OR (
            public.has_permission('pickups.view')
            AND public.can_access_city(pa.district_id, pa.city_id)
          )
        )
    )
  );

-- 2d. `order_assessments`: customer owner, city-scoped staff with orders.view, or assigned inspector
DROP POLICY IF EXISTS "order_assessments_select" ON public.order_assessments;
CREATE POLICY "order_assessments_select"
  ON public.order_assessments
  FOR SELECT
  TO authenticated
  USING (
    public.is_order_owner(order_id)
    OR public.is_assigned_inspector(order_id)
    OR EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_assessments.order_id
        AND public.has_permission('orders.view')
        AND public.can_access_city(o.district_id, o.city_id)
    )
  );

-- 2e. `order_status_history`: customer owner or city-scoped staff with orders.view
DROP POLICY IF EXISTS "order_status_history_select" ON public.order_status_history;
CREATE POLICY "order_status_history_select"
  ON public.order_status_history
  FOR SELECT
  TO authenticated
  USING (
    public.is_order_owner(order_id)
    OR EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_status_history.order_id
        AND public.has_permission('orders.view')
        AND public.can_access_city(o.district_id, o.city_id)
    )
  );

-- 2f. `offers` (if migration 0005 has created `public.offers`): order owner or super_admin
DO $$
BEGIN
  IF to_regclass('public.offers') IS NOT NULL THEN
    DROP POLICY IF EXISTS "offers_select_owner_or_admin" ON public.offers;
    CREATE POLICY "offers_select_owner_or_admin"
      ON public.offers
      FOR SELECT
      TO authenticated
      USING (
        public.is_order_owner(order_id)
        OR public.has_role('super_admin')
      );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Defense-in-Depth: Ensure `anon` Has Zero Direct Privileges on Sensitive Tables
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.orders,
  public.order_assessments,
  public.order_status_history,
  public.pickup_assignments,
  public.pickup_events,
  public.inspections,
  public.inspection_photos,
  public.payments,
  public.profiles,
  public.addresses,
  public.audit_logs,
  public.support_tickets,
  public.support_messages,
  public.notifications,
  public.inventory,
  public.expenses,
  public.user_roles,
  public.user_city_assignments
FROM anon;

DO $$
BEGIN
  IF to_regclass('public.offers') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.offers FROM anon;
  END IF;
END $$;
