-- ============================================================================
-- SOREĽ Platform - Migration 0002: Row Level Security (RLS) & Server-Enforced RBAC
-- Every exposed table has RLS enabled with least-privilege policies.
-- ============================================================================

-- Helper security functions (SECURITY DEFINER with fixed search_path)
CREATE OR REPLACE FUNCTION public.current_user_roles()
RETURNS TEXT[]
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(r.code), ARRAY[]::TEXT[])
  FROM user_roles ur
  JOIN roles r ON r.id = ur.role_id
  WHERE ur.user_id = auth.uid()
    AND ur.is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION public.has_role(role_code TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = auth.uid()
      AND ur.is_active = TRUE
      AND r.code = role_code
  );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(perm_code TEXT)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    LEFT JOIN role_permissions rp ON rp.role_id = r.id
    LEFT JOIN permissions p ON p.id = rp.permission_id
    WHERE ur.user_id = auth.uid()
      AND ur.is_active = TRUE
      AND (r.code = 'super_admin' OR p.code = perm_code)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_employee()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM profiles pr
    JOIN user_roles ur ON ur.user_id = pr.id AND ur.is_active = TRUE
    WHERE pr.id = auth.uid()
      AND pr.user_type = 'employee'
      AND pr.is_active = TRUE
      AND pr.deleted_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_city(target_district_id UUID, target_city_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_role('super_admin')
    OR public.has_role('operations_admin')
    OR public.has_role('finance_admin')
    OR public.has_role('support_executive')
    OR public.has_role('readonly_analyst')
    OR EXISTS (
      SELECT 1
      FROM user_city_assignments uca
      WHERE uca.user_id = auth.uid()
        AND (
          (uca.city_id IS NOT NULL AND uca.city_id = target_city_id)
          OR (uca.city_id IS NULL AND uca.district_id = target_district_id)
        )
    );
$$;

-- ----------------------------------------------------------------------------
-- Enable RLS on ALL tables
-- ----------------------------------------------------------------------------
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_city_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE states ENABLE ROW LEVEL SECURITY;
ALTER TABLE districts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE pincodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pickup_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE pricing_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE pricing_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE pickup_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE pickup_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE inspection_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE faqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE otp_verifications ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Public Catalogue, Locations & CMS (Read-only for active items)
-- ----------------------------------------------------------------------------
CREATE POLICY "public_read_active_states" ON states FOR SELECT USING (is_active = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_states" ON states FOR ALL USING (public.has_permission('locations.manage'));

CREATE POLICY "public_read_active_districts" ON districts FOR SELECT USING (is_active = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_districts" ON districts FOR ALL USING (public.has_permission('locations.manage'));

CREATE POLICY "public_read_active_cities" ON cities FOR SELECT USING (is_active = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_cities" ON cities FOR ALL USING (public.has_permission('locations.manage'));

CREATE POLICY "public_read_serviceable_pincodes" ON pincodes FOR SELECT USING (is_serviceable = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_pincodes" ON pincodes FOR ALL USING (public.has_permission('locations.manage'));

CREATE POLICY "public_read_active_slots" ON pickup_slots FOR SELECT USING (is_active = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_slots" ON pickup_slots FOR ALL USING (public.has_permission('locations.manage'));

CREATE POLICY "public_read_active_brands" ON brands FOR SELECT USING ((is_active = TRUE AND deleted_at IS NULL) OR public.is_employee());
CREATE POLICY "admin_manage_brands" ON brands FOR ALL USING (public.has_permission('catalogue.edit'));

CREATE POLICY "public_read_active_models" ON device_models FOR SELECT USING ((is_active = TRUE AND deleted_at IS NULL) OR public.is_employee());
CREATE POLICY "admin_manage_models" ON device_models FOR ALL USING (public.has_permission('catalogue.edit'));

CREATE POLICY "public_read_active_variants" ON device_variants FOR SELECT USING ((is_active = TRUE AND deleted_at IS NULL) OR public.is_employee());
CREATE POLICY "admin_manage_variants" ON device_variants FOR ALL USING (public.has_permission('catalogue.edit'));

CREATE POLICY "public_read_active_questions" ON assessment_questions FOR SELECT USING (is_active = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_questions" ON assessment_questions FOR ALL USING (public.has_permission('catalogue.edit'));

CREATE POLICY "public_read_active_options" ON assessment_options FOR SELECT USING (is_active = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_options" ON assessment_options FOR ALL USING (public.has_permission('catalogue.edit'));

CREATE POLICY "public_read_active_banners" ON banners FOR SELECT USING (is_active = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_banners" ON banners FOR ALL USING (public.has_permission('cms.manage'));

CREATE POLICY "public_read_active_faqs" ON faqs FOR SELECT USING (is_active = TRUE OR public.is_employee());
CREATE POLICY "admin_manage_faqs" ON faqs FOR ALL USING (public.has_permission('cms.manage'));

CREATE POLICY "public_read_public_settings" ON admin_settings FOR SELECT USING (is_public = TRUE OR public.has_permission('settings.view'));
CREATE POLICY "admin_manage_settings" ON admin_settings FOR ALL USING (public.has_permission('settings.manage'));

-- ----------------------------------------------------------------------------
-- Profiles & Addresses (Strict Customer Isolation)
-- ----------------------------------------------------------------------------
CREATE POLICY "profiles_self_select" ON profiles FOR SELECT USING (
  id = auth.uid()
  OR public.has_permission('customers.view')
  OR public.has_permission('employees.view')
);
CREATE POLICY "profiles_self_update" ON profiles FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid() AND user_type = (SELECT user_type FROM profiles WHERE id = auth.uid()));
CREATE POLICY "profiles_admin_manage" ON profiles FOR ALL USING (public.has_permission('employees.manage'));

CREATE POLICY "addresses_owner_all" ON addresses FOR ALL USING (user_id = auth.uid());
CREATE POLICY "addresses_ops_read" ON addresses FOR SELECT USING (public.has_permission('orders.view'));

-- ----------------------------------------------------------------------------
-- RBAC Tables (Super Admin manages; employees can read their own roles)
-- ----------------------------------------------------------------------------
CREATE POLICY "roles_employee_read" ON roles FOR SELECT USING (public.is_employee());
CREATE POLICY "roles_super_admin_manage" ON roles FOR ALL USING (public.has_role('super_admin'));

CREATE POLICY "permissions_employee_read" ON permissions FOR SELECT USING (public.is_employee());
CREATE POLICY "permissions_super_admin_manage" ON permissions FOR ALL USING (public.has_role('super_admin'));

CREATE POLICY "role_permissions_employee_read" ON role_permissions FOR SELECT USING (public.is_employee());
CREATE POLICY "role_permissions_super_admin_manage" ON role_permissions FOR ALL USING (public.has_role('super_admin'));

CREATE POLICY "user_roles_self_or_admin_read" ON user_roles FOR SELECT USING (user_id = auth.uid() OR public.has_permission('employees.view'));
CREATE POLICY "user_roles_super_admin_manage" ON user_roles FOR ALL USING (public.has_role('super_admin'));

CREATE POLICY "city_assignments_self_or_admin_read" ON user_city_assignments FOR SELECT USING (user_id = auth.uid() OR public.has_permission('employees.view'));
CREATE POLICY "city_assignments_admin_manage" ON user_city_assignments FOR ALL USING (public.has_permission('employees.manage'));

-- ----------------------------------------------------------------------------
-- Pricing & Quotations (Server-computed; customers read only own quotes)
-- ----------------------------------------------------------------------------
CREATE POLICY "pricing_versions_employee_read" ON pricing_versions FOR SELECT USING (public.has_permission('pricing.view'));
CREATE POLICY "pricing_versions_manage" ON pricing_versions FOR ALL USING (public.has_permission('pricing.edit'));

CREATE POLICY "pricing_rules_employee_read" ON pricing_rules FOR SELECT USING (public.has_permission('pricing.view'));
CREATE POLICY "pricing_rules_manage" ON pricing_rules FOR ALL USING (public.has_permission('pricing.edit'));

CREATE POLICY "quotations_customer_or_staff_read" ON quotations FOR SELECT USING (
  customer_id = auth.uid()
  OR public.has_permission('orders.view')
  OR public.has_permission('pricing.view')
);

CREATE POLICY "quotation_items_read" ON quotation_items FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM quotations q
    WHERE q.id = quotation_items.quotation_id
      AND (q.customer_id = auth.uid() OR public.has_permission('orders.view'))
  )
);

-- ----------------------------------------------------------------------------
-- Orders, Assessments & Status History (City-scoped & Role-scoped)
-- ----------------------------------------------------------------------------
CREATE POLICY "orders_select_policy" ON orders FOR SELECT USING (
  customer_id = auth.uid()
  OR (
    public.has_permission('orders.view')
    AND public.can_access_city(district_id, city_id)
  )
  OR EXISTS (
    SELECT 1 FROM pickup_assignments pa
    WHERE pa.order_id = orders.id AND pa.agent_id = auth.uid()
  )
  OR EXISTS (
    SELECT 1 FROM inspections ins
    WHERE ins.order_id = orders.id AND ins.inspector_id = auth.uid()
  )
);

CREATE POLICY "order_assessments_select" ON order_assessments FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM orders o
    WHERE o.id = order_assessments.order_id
      AND (
        o.customer_id = auth.uid()
        OR (public.has_permission('orders.view') AND public.can_access_city(o.district_id, o.city_id))
        OR EXISTS (SELECT 1 FROM inspections ins WHERE ins.order_id = o.id AND ins.inspector_id = auth.uid())
      )
  )
);

CREATE POLICY "order_status_history_select" ON order_status_history FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM orders o
    WHERE o.id = order_status_history.order_id
      AND (
        o.customer_id = auth.uid()
        OR (public.has_permission('orders.view') AND public.can_access_city(o.district_id, o.city_id))
      )
  )
);

-- ----------------------------------------------------------------------------
-- Pickups & Inspections (Strict Agent / Inspector Scoping)
-- ----------------------------------------------------------------------------
CREATE POLICY "pickups_select_policy" ON pickup_assignments FOR SELECT USING (
  agent_id = auth.uid()
  OR (
    public.has_permission('pickups.view')
    AND public.can_access_city(district_id, city_id)
  )
  OR EXISTS (
    SELECT 1 FROM orders o WHERE o.id = pickup_assignments.order_id AND o.customer_id = auth.uid()
  )
);

CREATE POLICY "pickup_events_select_policy" ON pickup_events FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM pickup_assignments pa
    WHERE pa.id = pickup_events.pickup_assignment_id
      AND (
        pa.agent_id = auth.uid()
        OR (public.has_permission('pickups.view') AND public.can_access_city(pa.district_id, pa.city_id))
      )
  )
);

CREATE POLICY "inspections_select_policy" ON inspections FOR SELECT USING (
  inspector_id = auth.uid()
  OR public.has_permission('inspections.view')
);

CREATE POLICY "inspection_photos_select_policy" ON inspection_photos FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM inspections ins
    WHERE ins.id = inspection_photos.inspection_id
      AND (ins.inspector_id = auth.uid() OR public.has_permission('inspections.view'))
  )
);

-- ----------------------------------------------------------------------------
-- Payments, Inventory & Expenses (Finance & Operations RBAC)
-- ----------------------------------------------------------------------------
CREATE POLICY "payments_select_policy" ON payments FOR SELECT USING (
  customer_id = auth.uid()
  OR public.has_permission('payments.view')
);

CREATE POLICY "inventory_select_policy" ON inventory FOR SELECT USING (
  public.has_permission('inventory.view')
);
CREATE POLICY "inventory_manage_policy" ON inventory FOR ALL USING (
  public.has_permission('inventory.edit')
);

CREATE POLICY "expenses_select_policy" ON expenses FOR SELECT USING (
  public.has_permission('finance.view')
);
CREATE POLICY "expenses_manage_policy" ON expenses FOR ALL USING (
  public.has_permission('finance.edit')
);

-- ----------------------------------------------------------------------------
-- Support, Notifications & Audit Logs
-- ----------------------------------------------------------------------------
CREATE POLICY "support_tickets_select" ON support_tickets FOR SELECT USING (
  customer_id = auth.uid()
  OR public.has_permission('support.view')
);
CREATE POLICY "support_tickets_customer_insert" ON support_tickets FOR INSERT WITH CHECK (
  customer_id = auth.uid()
);

CREATE POLICY "support_messages_select" ON support_messages FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM support_tickets st
    WHERE st.id = support_messages.ticket_id
      AND (
        (st.customer_id = auth.uid() AND support_messages.is_internal = FALSE)
        OR public.has_permission('support.view')
      )
  )
);

CREATE POLICY "notifications_self_select" ON notifications FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "notifications_self_update" ON notifications FOR UPDATE USING (user_id = auth.uid());

CREATE POLICY "audit_logs_admin_read" ON audit_logs FOR SELECT USING (public.has_permission('audit.view'));

-- idempotency_keys & otp_verifications are server-only (no client policies; service role only)
