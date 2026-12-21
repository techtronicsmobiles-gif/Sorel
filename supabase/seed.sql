-- ============================================================================
-- SOREĽ Platform - Seed Data (Roles, Permissions, 4 Initial Tamil Nadu Districts,
-- Real India Post Pincodes, Pickup Slots, Dynamic Assessment Questions, FAQs, Settings)
-- NOTE: Does NOT create any default or weak Super Admin password.
-- Use scripts/bootstrap-admin.mjs with environment variables for initial admin setup.
-- ============================================================================

-- 1. System Roles (8 required roles)
INSERT INTO roles (code, name, description, requires_city_scope, requires_mfa) VALUES
  ('super_admin', 'Super Admin', 'Full platform governance including roles, permissions, pricing versions, and settings.', FALSE, TRUE),
  ('operations_admin', 'Operations Admin', 'Manages orders, pickups, inspections, catalogue, and service areas across all districts.', FALSE, TRUE),
  ('city_manager', 'City Manager', 'Manages orders, pickups, and operations within assigned districts/cities.', TRUE, TRUE),
  ('pickup_agent', 'Pickup Agent', 'Views and updates only their assigned pickup schedules and pickup events.', TRUE, FALSE),
  ('inspection_agent', 'Inspection Agent', 'Performs physical device inspections, uploads evidence, and submits inspection results.', TRUE, FALSE),
  ('finance_admin', 'Finance Admin', 'Manages purchase payouts, payment verification, expenses, and financial exports.', FALSE, TRUE),
  ('support_executive', 'Support Executive', 'Handles customer support tickets and authorized order inquiries.', FALSE, FALSE),
  ('readonly_analyst', 'Read-only Analyst', 'Read-only visibility into analytics, orders, and reports without mutation rights.', FALSE, FALSE)
ON CONFLICT (code) DO NOTHING;

-- 2. Granular Permissions
INSERT INTO permissions (code, module, action, description) VALUES
  ('dashboard.view', 'dashboard', 'view', 'View admin KPI dashboard'),
  ('orders.view', 'orders', 'view', 'View orders'),
  ('orders.edit', 'orders', 'edit', 'Update order status and internal notes'),
  ('orders.approve', 'orders', 'approve', 'Approve order transitions and final offers'),
  ('pickups.view', 'pickups', 'view', 'View pickup assignments'),
  ('pickups.create', 'pickups', 'create', 'Assign pickup agents and schedule pickups'),
  ('pickups.edit', 'pickups', 'edit', 'Update pickup status and events'),
  ('inspections.view', 'inspections', 'view', 'View inspection records'),
  ('inspections.create', 'inspections', 'create', 'Create and assign inspections'),
  ('inspections.edit', 'inspections', 'edit', 'Submit inspection findings and upload photos'),
  ('inspections.approve', 'inspections', 'approve', 'Approve inspection and release final offer'),
  ('customers.view', 'customers', 'view', 'View customer profiles and order history'),
  ('catalogue.view', 'catalogue', 'view', 'View brands, models, variants, and assessment questions'),
  ('catalogue.create', 'catalogue', 'create', 'Create catalogue records'),
  ('catalogue.edit', 'catalogue', 'edit', 'Edit catalogue records'),
  ('catalogue.delete', 'catalogue', 'delete', 'Archive/delete catalogue records'),
  ('pricing.view', 'pricing', 'view', 'View pricing versions and rules'),
  ('pricing.edit', 'pricing', 'edit', 'Create and edit pricing rules'),
  ('pricing.approve', 'pricing', 'approve', 'Activate pricing versions'),
  ('locations.view', 'locations', 'view', 'View states, districts, cities, and pincodes'),
  ('locations.manage', 'locations', 'manage', 'Manage serviceable locations and pincodes'),
  ('employees.view', 'employees', 'view', 'View employee accounts and assignments'),
  ('employees.manage', 'employees', 'manage', 'Manage employees and city assignments'),
  ('roles.manage', 'roles', 'manage', 'Manage roles and permissions'),
  ('inventory.view', 'inventory', 'view', 'View acquired device inventory'),
  ('inventory.edit', 'inventory', 'edit', 'Update inventory status, grade, and storage'),
  ('payments.view', 'payments', 'view', 'View customer purchase payments'),
  ('payments.create', 'payments', 'create', 'Initiate purchase payouts'),
  ('payments.approve', 'payments', 'approve', 'Verify and approve payout completion'),
  ('finance.view', 'finance', 'view', 'View expenses and financial summaries'),
  ('finance.edit', 'finance', 'edit', 'Record expenses and refurbishment costs'),
  ('reports.view', 'reports', 'view', 'View operational and financial reports'),
  ('reports.export', 'reports', 'export', 'Export permitted reports'),
  ('support.view', 'support', 'view', 'View support tickets'),
  ('support.edit', 'support', 'edit', 'Respond to and resolve support tickets'),
  ('cms.manage', 'cms', 'manage', 'Manage banners and FAQs'),
  ('settings.view', 'settings', 'view', 'View admin settings'),
  ('settings.manage', 'settings', 'manage', 'Modify system settings'),
  ('audit.view', 'audit', 'view', 'View immutable audit logs')
ON CONFLICT (code) DO NOTHING;

-- 3. Role-Permission Matrix
WITH mapping(role_code, perm_code) AS (
  VALUES
    -- Operations Admin
    ('operations_admin', 'dashboard.view'),
    ('operations_admin', 'orders.view'), ('operations_admin', 'orders.edit'), ('operations_admin', 'orders.approve'),
    ('operations_admin', 'pickups.view'), ('operations_admin', 'pickups.create'), ('operations_admin', 'pickups.edit'),
    ('operations_admin', 'inspections.view'), ('operations_admin', 'inspections.create'), ('operations_admin', 'inspections.edit'), ('operations_admin', 'inspections.approve'),
    ('operations_admin', 'customers.view'),
    ('operations_admin', 'catalogue.view'), ('operations_admin', 'catalogue.create'), ('operations_admin', 'catalogue.edit'),
    ('operations_admin', 'pricing.view'),
    ('operations_admin', 'locations.view'), ('operations_admin', 'locations.manage'),
    ('operations_admin', 'employees.view'),
    ('operations_admin', 'inventory.view'), ('operations_admin', 'inventory.edit'),
    ('operations_admin', 'reports.view'),
    ('operations_admin', 'support.view'), ('operations_admin', 'support.edit'),
    ('operations_admin', 'cms.manage'),
    -- City Manager (city-scoped via RLS + server checks)
    ('city_manager', 'dashboard.view'),
    ('city_manager', 'orders.view'), ('city_manager', 'orders.edit'),
    ('city_manager', 'pickups.view'), ('city_manager', 'pickups.create'), ('city_manager', 'pickups.edit'),
    ('city_manager', 'inspections.view'), ('city_manager', 'inspections.create'),
    ('city_manager', 'inventory.view'),
    ('city_manager', 'reports.view'),
    -- Pickup Agent
    ('pickup_agent', 'pickups.view'), ('pickup_agent', 'pickups.edit'),
    -- Inspection Agent
    ('inspection_agent', 'inspections.view'), ('inspection_agent', 'inspections.edit'),
    -- Finance Admin
    ('finance_admin', 'dashboard.view'),
    ('finance_admin', 'orders.view'),
    ('finance_admin', 'payments.view'), ('finance_admin', 'payments.create'), ('finance_admin', 'payments.approve'),
    ('finance_admin', 'finance.view'), ('finance_admin', 'finance.edit'),
    ('finance_admin', 'inventory.view'),
    ('finance_admin', 'reports.view'), ('finance_admin', 'reports.export'),
    ('finance_admin', 'audit.view'),
    -- Support Executive
    ('support_executive', 'orders.view'),
    ('support_executive', 'customers.view'),
    ('support_executive', 'support.view'), ('support_executive', 'support.edit'),
    -- Read-only Analyst
    ('readonly_analyst', 'dashboard.view'),
    ('readonly_analyst', 'orders.view'),
    ('readonly_analyst', 'catalogue.view'),
    ('readonly_analyst', 'pricing.view'),
    ('readonly_analyst', 'locations.view'),
    ('readonly_analyst', 'inventory.view'),
    ('readonly_analyst', 'finance.view'),
    ('readonly_analyst', 'reports.view')
)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM mapping m
JOIN roles r ON r.code = m.role_code
JOIN permissions p ON p.code = m.perm_code
ON CONFLICT DO NOTHING;

-- 4. Operational Geography: Tamil Nadu -> 4 Initial Districts -> Cities -> Real Pincodes
INSERT INTO states (code, name, is_active) VALUES ('TN', 'Tamil Nadu', TRUE)
ON CONFLICT (code) DO NOTHING;

WITH tn AS (SELECT id FROM states WHERE code = 'TN')
INSERT INTO districts (state_id, code, name, is_active, launch_order)
SELECT tn.id, d.code, d.name, TRUE, d.ord
FROM tn, (VALUES
  ('KK', 'Kanyakumari', 1),
  ('TNV', 'Tirunelveli', 2),
  ('TTK', 'Thoothukudi', 3),
  ('TNK', 'Tenkasi', 4)
) AS d(code, name, ord)
ON CONFLICT (code) DO NOTHING;

WITH dist AS (SELECT id, code FROM districts)
INSERT INTO cities (district_id, name, is_active)
SELECT d.id, c.name, TRUE
FROM dist d
JOIN (VALUES
  ('KK', 'Nagercoil'), ('KK', 'Marthandam'), ('KK', 'Kanyakumari'), ('KK', 'Colachel'),
  ('TNV', 'Tirunelveli'), ('TNV', 'Palayamkottai'), ('TNV', 'Ambasamudram'), ('TNV', 'Valliyur'),
  ('TTK', 'Thoothukudi'), ('TTK', 'Kovilpatti'), ('TTK', 'Tiruchendur'), ('TTK', 'Srivaikuntam'),
  ('TNK', 'Tenkasi'), ('TNK', 'Sankarankovil'), ('TNK', 'Kadayanallur'), ('TNK', 'Courtallam')
) AS c(dcode, name) ON c.dcode = d.code
ON CONFLICT (district_id, name) DO NOTHING;

WITH city_ref AS (
  SELECT c.id AS city_id, c.district_id, c.name AS city_name
  FROM cities c
)
INSERT INTO pincodes (city_id, district_id, code, area_name, is_serviceable, pickup_lead_days)
SELECT cr.city_id, cr.district_id, p.code, p.area, TRUE, 1
FROM city_ref cr
JOIN (VALUES
  -- Kanyakumari District
  ('Nagercoil', '629001', 'Nagercoil H.O'),
  ('Nagercoil', '629002', 'Vadasery / Nagercoil'),
  ('Nagercoil', '629003', 'Nagercoil Industrial Estate'),
  ('Nagercoil', '629004', 'Kottar / Nagercoil'),
  ('Marthandam', '629165', 'Marthandam'),
  ('Kanyakumari', '629702', 'Kanyakumari Town'),
  ('Colachel', '629251', 'Colachel'),
  -- Tirunelveli District
  ('Tirunelveli', '627001', 'Tirunelveli Junction'),
  ('Tirunelveli', '627006', 'Tirunelveli Town'),
  ('Palayamkottai', '627002', 'Palayamkottai'),
  ('Palayamkottai', '627007', 'Perumalpuram'),
  ('Ambasamudram', '627401', 'Ambasamudram'),
  ('Valliyur', '627117', 'Valliyur'),
  -- Thoothukudi (Tuticorin) District
  ('Thoothukudi', '628001', 'Thoothukudi H.O'),
  ('Thoothukudi', '628002', 'Thoothukudi Melur'),
  ('Thoothukudi', '628003', 'Bryant Nagar / Thoothukudi'),
  ('Thoothukudi', '628008', 'Millerpuram'),
  ('Kovilpatti', '628501', 'Kovilpatti'),
  ('Tiruchendur', '628215', 'Tiruchendur'),
  ('Srivaikuntam', '628601', 'Srivaikuntam'),
  -- Tenkasi District
  ('Tenkasi', '627811', 'Tenkasi H.O'),
  ('Courtallam', '627802', 'Courtallam'),
  ('Sankarankovil', '627756', 'Sankarankovil'),
  ('Kadayanallur', '627751', 'Kadayanallur')
) AS p(city_name, code, area) ON p.city_name = cr.city_name
ON CONFLICT (code) DO NOTHING;

-- 5. Default Pickup Slots (Global defaults when city_id IS NULL, idempotent without duplicates)
INSERT INTO pickup_slots (city_id, label, start_time, end_time, max_bookings, is_active)
SELECT NULL, v.label, v.start_time::TIME, v.end_time::TIME, v.max_bookings, TRUE
FROM (VALUES
  ('10:00 AM - 01:00 PM', '10:00', '13:00', 12),
  ('01:00 PM - 04:00 PM', '13:00', '16:00', 12),
  ('04:00 PM - 07:00 PM', '16:00', '19:00', 12)
) AS v(label, start_time, end_time, max_bookings)
WHERE NOT EXISTS (
  SELECT 1 FROM pickup_slots ps
  WHERE ps.city_id IS NULL AND lower(ps.label) = lower(v.label)
);

-- 6. Initial Pricing Version v1
INSERT INTO pricing_versions (version_number, name, notes, status, effective_from, activated_at)
VALUES (1, 'Launch Pricing v1.0', 'Initial southern Tamil Nadu buyback valuation matrix.', 'active', NOW(), NOW())
ON CONFLICT (version_number) DO NOTHING;

-- 7. Dynamic Assessment Questions & Options
INSERT INTO assessment_questions (code, category, step_group, question_text, help_text, input_type, display_order) VALUES
  ('display_condition', 'display', 'screen', 'What is the condition of the display?', 'Inspect for cracks, dead pixels, lines, or discoloration.', 'single_choice', 10),
  ('touchscreen_working', 'touchscreen', 'screen', 'Does the touchscreen respond accurately across the entire display?', 'Test typing and dragging an icon across all corners.', 'single_choice', 20),
  ('body_condition', 'body', 'body', 'What is the physical condition of the frame and back panel?', 'Check for dents, bends, or cracked back glass.', 'single_choice', 30),
  ('battery_health', 'battery', 'hardware', 'How is the battery health and backup?', 'On iPhone, check Settings > Battery > Battery Health.', 'single_choice', 40),
  ('camera_working', 'camera', 'hardware', 'Are both front and rear cameras working properly?', 'Check focus, flash, and camera lens glass.', 'single_choice', 50),
  ('audio_working', 'audio', 'hardware', 'Are speakers, earpiece, and microphones working clearly?', 'Test a voice call and loudspeaker playback.', 'single_choice', 60),
  ('charging_port', 'charging', 'hardware', 'Does the charging port work reliably without looseness?', 'Plug in a charger and confirm steady charging.', 'single_choice', 70),
  ('buttons_working', 'buttons', 'hardware', 'Are power, volume, and mute/action buttons working?', 'Press each physical button to confirm tactile response.', 'single_choice', 80),
  ('connectivity_working', 'connectivity', 'hardware', 'Are cellular calls, Wi-Fi, and Bluetooth working properly?', 'Verify SIM signal, Wi-Fi connection, and Bluetooth.', 'single_choice', 90),
  ('biometrics_working', 'biometrics', 'hardware', 'Is Face ID / Fingerprint sensor working properly?', 'Ensure biometric unlock registers and unlocks.', 'single_choice', 100),
  ('repair_history', 'repair_history', 'history', 'Has the device ever been repaired or had parts replaced?', 'Include screen, battery, or motherboard replacements.', 'single_choice', 110),
  ('water_damage', 'water_damage', 'history', 'Has the device ever suffered liquid or water damage?', 'Select Yes if liquid entered the device or LCI triggered.', 'single_choice', 120),
  ('accessories', 'accessories', 'accessories', 'Which original accessories are included?', 'Original box with matching IMEI and original charger.', 'single_choice', 130)
ON CONFLICT (code) DO NOTHING;

WITH q AS (SELECT id, code FROM assessment_questions)
INSERT INTO assessment_options (question_id, code, label, description, deduction_type, deduction_value, display_order)
SELECT q.id, o.code, o.label, o.descr, o.dtype, o.dval, o.ord
FROM q
JOIN (VALUES
  ('display_condition', 'flawless', 'Flawless Display', 'No scratches, spots, lines, or discoloration', 'percentage', 0.00, 1),
  ('display_condition', 'minor_scratches', 'Minor Scratches', 'Light hairline scratches visible only under bright light', 'percentage', 6.00, 2),
  ('display_condition', 'cracked_glass', 'Cracked Glass (Display Works)', 'Glass is cracked but display has no spots or lines', 'percentage', 20.00, 3),
  ('display_condition', 'spots_or_lines', 'Dead Pixels / Lines / Discoloration', 'Visible spots, green/pink lines, or major discoloration', 'percentage', 35.00, 4),

  ('touchscreen_working', 'yes', 'Yes, Fully Responsive', 'Touch works smoothly across the entire screen', 'percentage', 0.00, 1),
  ('touchscreen_working', 'partial', 'Partially Responsive / Ghost Touch', 'Dead zones or intermittent touch response', 'percentage', 18.00, 2),
  ('touchscreen_working', 'no', 'Not Working', 'Touchscreen does not respond', 'percentage', 30.00, 3),

  ('body_condition', 'flawless', 'Like New', 'No dents, chips, or back glass cracks', 'percentage', 0.00, 1),
  ('body_condition', 'minor_wear', 'Light Wear / Minor Scuffs', 'Small marks from regular case use', 'percentage', 5.00, 2),
  ('body_condition', 'dents_or_cracked_back', 'Visible Dents or Cracked Back Panel', 'Noticeable dents, heavy scratches, or cracked back glass', 'percentage', 14.00, 3),
  ('body_condition', 'bent_frame', 'Bent Frame / Missing Panel', 'Frame is bent or back panel is missing', 'percentage', 22.00, 4),

  ('battery_health', 'above_85', '85% and Above (Healthy)', 'Strong all-day battery health', 'percentage', 0.00, 1),
  ('battery_health', '75_to_84', '75% - 84% (Moderate Wear)', 'Normal aging, still holds charge well', 'percentage', 6.00, 2),
  ('battery_health', 'below_75', 'Below 75% / Service Needed', 'Rapid drain, swollen battery, or service warning', 'percentage', 14.00, 3),

  ('camera_working', 'yes', 'Both Cameras Working', 'Clear focus, intact lens glass, flash works', 'percentage', 0.00, 1),
  ('camera_working', 'glass_cracked', 'Camera Glass Cracked Only', 'Lens glass cracked, sensors still work', 'percentage', 6.00, 2),
  ('camera_working', 'faulty', 'Front or Rear Camera Faulty', 'Blurry focus, black screen, or broken camera module', 'percentage', 15.00, 3),

  ('audio_working', 'yes', 'All Audio Clear', 'Speakers, receiver, and mic work normally', 'percentage', 0.00, 1),
  ('audio_working', 'faulty', 'Speaker / Mic / Earpiece Issue', 'Distorted sound, low volume, or dead mic', 'percentage', 10.00, 2),

  ('charging_port', 'yes', 'Working Properly', 'Charges consistently and holds cable firmly', 'percentage', 0.00, 1),
  ('charging_port', 'loose_or_faulty', 'Loose / Not Charging Properly', 'Requires cable angle adjustment or fails to charge', 'percentage', 10.00, 2),

  ('buttons_working', 'yes', 'All Buttons Working', 'Power, volume, and mute buttons function normally', 'percentage', 0.00, 1),
  ('buttons_working', 'faulty', 'One or More Buttons Faulty', 'Stuck, broken, or unresponsive physical button', 'percentage', 7.00, 2),

  ('connectivity_working', 'yes', 'All Connectivity Working', 'SIM calls, 4G/5G, Wi-Fi, and Bluetooth work', 'percentage', 0.00, 1),
  ('connectivity_working', 'faulty', 'Network / Wi-Fi / Bluetooth Issue', 'No SIM signal, weak Wi-Fi, or Bluetooth failure', 'percentage', 20.00, 2),

  ('biometrics_working', 'yes', 'Working Properly', 'Face ID or Fingerprint unlocks reliably', 'percentage', 0.00, 1),
  ('biometrics_working', 'faulty', 'Not Working', 'Face ID / Touch ID / Fingerprint sensor fails', 'percentage', 12.00, 2),

  ('repair_history', 'never', 'Never Repaired', 'All original factory parts', 'percentage', 0.00, 1),
  ('repair_history', 'authorized', 'Authorized Service Center Repair', 'Repaired with genuine OEM parts', 'percentage', 4.00, 2),
  ('repair_history', 'third_party', 'Local / Third-Party Shop Repair', 'Non-OEM display, battery, or board repair', 'percentage', 15.00, 3),

  ('water_damage', 'no', 'No Water Damage', 'Device has never been exposed to liquid damage', 'percentage', 0.00, 1),
  ('water_damage', 'yes', 'Yes, Liquid Damage History', 'Device had water exposure or moisture damage', 'percentage', 25.00, 2),

  ('accessories', 'box_and_charger', 'Original Box (Same IMEI) + Charger', 'Both original box and charger available', 'fixed', 0.00, 1),
  ('accessories', 'charger_only', 'Original Charger Only', 'Original charger available without box', 'fixed', 500.00, 2),
  ('accessories', 'box_only', 'Original Box Only', 'Original box available without charger', 'fixed', 500.00, 3),
  ('accessories', 'none', 'Phone Only (No Accessories)', 'Device only, no original box or charger', 'fixed', 1000.00, 4)
) AS o(qcode, code, label, descr, dtype, dval, ord) ON o.qcode = q.code
ON CONFLICT (question_id, code) DO NOTHING;

-- 8. FAQs & Public Settings (idempotent without duplicates)
INSERT INTO faqs (category, question, answer, display_order, is_active)
SELECT v.category, v.question, v.answer, v.display_order, TRUE
FROM (VALUES
  ('process', 'Where does SOREĽ currently offer doorstep pickup?', 'SOREĽ currently operates doorstep pickup and physical inspection across Kanyakumari, Tirunelveli, Thoothukudi (Tuticorin), and Tenkasi districts in Tamil Nadu.', 10),
  ('pricing', 'Is the online estimate the final price?', 'The online estimate is calculated by our server using your selected model, variant, and declared condition. Our inspector verifies the device physically at pickup and generates a final offer, which you are free to accept or reject with zero obligation.', 20),
  ('payment', 'When and how do I get paid?', 'Once you accept the final purchase offer and IMEI/ownership verification is complete, payment is processed directly to your verified UPI ID or bank account via IMPS/NEFT.', 30),
  ('security', 'What should I do before handing over my smartphone?', 'Back up your data, sign out of iCloud or Google accounts, remove your SIM/SD card, and keep a valid government ID ready for ownership verification.', 40)
) AS v(category, question, answer, display_order)
WHERE NOT EXISTS (
  SELECT 1 FROM faqs f WHERE lower(f.question) = lower(v.question)
);

INSERT INTO admin_settings (key, value, description, is_public) VALUES
  ('brand_name', '"SOREĽ"'::jsonb, 'Official platform brand name', TRUE),
  ('support_phone', '"+91-4652-000000"'::jsonb, 'Customer support phone number', TRUE),
  ('support_email', '"support@sorel.in"'::jsonb, 'Customer support email address', TRUE),
  ('quote_validity_days', '7'::jsonb, 'Number of days an online quotation stays valid', TRUE),
  ('require_otp_for_booking', 'true'::jsonb, 'Require phone verification before confirming pickup booking', FALSE)
ON CONFLICT (key) DO NOTHING;
