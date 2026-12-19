import {
  getAdminClient,
  requireEmployee,
  ok,
  fail,
  readJsonBody,
  recordAudit,
  enqueueNotification,
} from './server.js'
import { GLOBAL_SCOPE_ROLES, ROLE_CODES, canAccessLocationScope } from '../../src/lib/rbac.js'
import { validateTransition } from '../../src/lib/order-state-machine.js'
import { calculateServerValuation, generateQuoteReference } from '../../src/lib/pricing.js'
import {
  formatMaskedImeiFromLast4,
  getClientIpFromHeaders,
  hashImei,
  isValidImei,
} from '../../src/lib/security.js'
import {
  inspectionSubmitSchema,
  orderStatusUpdateSchema,
  paymentInitiateSchema,
  pickupAssignmentSchema,
  pickupEventSchema,
} from '../../src/lib/validation.js'

export async function handleAdminRoutes(req, res, pathname, searchParams) {
  const method = req.method
  const ip = getClientIpFromHeaders(req.headers)
  const admin = getAdminClient()

  // 1. Admin Dashboard KPIs
  if (pathname === '/api/admin/dashboard' && method === 'GET') {
    const actor = await requireEmployee(req, res, 'dashboard.view')
    if (!actor) return true

    let q = admin.from('orders').select('id, status, estimated_price, final_offer_price, district_id, created_at, districts(name)')
    const from = searchParams.get('from')
    const to = searchParams.get('to')
    if (from) q = q.gte('created_at', `${from}T00:00:00Z`)
    if (to) q = q.lte('created_at', `${to}T23:59:59Z`)

    if (!actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))) {
      const districtIds = actor.cityAssignments.map((a) => a.district_id).filter(Boolean)
      if (!districtIds.length) return ok(res, { kpis: {}, districtPerformance: [] })
      q = q.in('district_id', districtIds)
    }

    const [{ data: orders }, { data: payments }, { data: inventory }, { data: expenses }] = await Promise.all([
      q,
      admin.from('payments').select('amount, status'),
      admin.from('inventory').select('id, status'),
      admin.from('expenses').select('amount'),
    ])

    const list = orders || []
    const count = (s) => list.filter((o) => s.includes(o.status)).length
    const districtMap = new Map()
    for (const o of list) {
      const name = o.districts?.name || 'Unassigned'
      const cur = districtMap.get(name) || { district: name, bookings: 0, completed: 0, expenditure: 0 }
      cur.bookings += 1
      if (['COMPLETED', 'PAID'].includes(o.status)) {
        cur.completed += 1
        cur.expenditure += Number(o.final_offer_price || o.estimated_price || 0)
      }
      districtMap.set(name, cur)
    }

    return ok(res, {
      kpis: {
        totalBookings: list.length,
        newRequests: count(['REQUESTED']),
        confirmedOrders: count(['CONFIRMED']),
        pickupsScheduled: count(['PICKUP_ASSIGNED', 'PICKUP_SCHEDULED']),
        pendingInspections: count(['PICKED_UP', 'INSPECTION_PENDING']),
        offersAwaitingResponse: count(['OFFER_PENDING']),
        paymentsPending: count(['OFFER_ACCEPTED', 'PAYMENT_PENDING', 'PAYMENT_PROCESSING']),
        completedOrders: count(['COMPLETED', 'PAID']),
        cancelledOrders: count(['CANCELLED', 'OFFER_REJECTED', 'RETURNED']),
        purchaseExpenditure: (payments || []).filter((p) => p.status === 'PAID').reduce((s, p) => s + Number(p.amount || 0), 0),
        operationalExpenses: (expenses || []).reduce((s, e) => s + Number(e.amount || 0), 0),
        inventoryCount: (inventory || []).filter((i) => !['DISPOSED', 'ARCHIVED'].includes(i.status)).length,
      },
      districtPerformance: Array.from(districtMap.values()),
    })
  }

  // 2. Admin Orders List & Status Transition
  if (pathname === '/api/admin/orders' && method === 'GET') {
    const actor = await requireEmployee(req, res, 'orders.view')
    if (!actor) return true
    let q = admin
      .from('orders')
      .select('*, device_models(name, brands(name)), device_variants(label), districts(name), cities(name)', { count: 'exact' })

    if (!actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))) {
      const dIds = actor.cityAssignments.map((a) => a.district_id).filter(Boolean)
      if (!dIds.length) return ok(res, { items: [], total: 0 })
      q = q.in('district_id', dIds)
    }
    const status = searchParams.get('status')
    const search = searchParams.get('search')?.trim()
    if (status) q = q.eq('status', status)
    if (search) q = q.or(`order_reference.ilike.%${search}%,customer_name.ilike.%${search}%,customer_phone.ilike.%${search}%`)

    const { data, count, error } = await q.order('created_at', { ascending: false }).limit(100)
    if (error) return fail(res, error.message, 500)
    return ok(res, { items: data || [], total: count || 0 })
  }

  const adminOrderMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/)
  if (adminOrderMatch && method === 'PATCH') {
    const actor = await requireEmployee(req, res, ['orders.edit', 'orders.approve'])
    if (!actor) return true
    const body = await readJsonBody(req)
    const parsed = orderStatusUpdateSchema.safeParse(body)
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { data: order } = await admin.from('orders').select('*').eq('id', adminOrderMatch[1]).single()
    if (!order) return fail(res, 'Order not found.', 404)
    if (!canAccessLocationScope({ roles: actor.roles, cityAssignments: actor.cityAssignments, districtId: order.district_id, cityId: order.city_id })) {
      return fail(res, 'Forbidden: Outside your assigned city/district.', 403)
    }

    const check = validateTransition({ fromStatus: order.status, toStatus: parsed.data.status, actorPermissions: actor.permissions, reason: parsed.data.reason })
    if (!check.valid) return fail(res, check.error, 409)

    const { data: updated, error } = await admin
      .from('orders')
      .update({ status: parsed.data.status, ...(parsed.data.internalNotes !== undefined ? { internal_notes: parsed.data.internalNotes } : {}) })
      .eq('id', order.id)
      .select('*')
      .single()
    if (error) return fail(res, error.message, 500)

    if (parsed.data.status === 'COMPLETED') {
      await admin.from('inventory').upsert(
        {
          sku_code: `SRL-INV-${order.order_reference}`,
          order_id: order.id,
          model_id: order.model_id,
          variant_id: order.variant_id,
          imei_hash: order.imei_hash,
          imei_last4: order.imei_last4,
          acquired_price: order.final_offer_price ?? order.estimated_price,
          condition_grade: 'B',
          status: 'ACQUIRED',
        },
        { onConflict: 'order_id' }
      )
    }

    await admin.from('order_status_history').insert({
      order_id: order.id,
      from_status: order.status,
      to_status: parsed.data.status,
      actor_id: actor.user.id,
      actor_role: actor.roles[0],
      reason: parsed.data.reason || 'Updated by admin',
    })
    await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'ORDER_STATUS_UPDATED', entityType: 'orders', entityId: order.id, beforeState: { status: order.status }, afterState: { status: parsed.data.status }, ipAddress: ip })
    return ok(res, updated)
  }

  // 3. Pickups
  if (pathname === '/api/admin/pickups') {
    if (method === 'GET') {
      const actor = await requireEmployee(req, res, 'pickups.view')
      if (!actor) return true
      let q = admin.from('pickup_assignments').select('*, orders(order_reference, customer_name, customer_phone, status), agent:profiles!pickup_assignments_agent_id_fkey(full_name), districts(name), cities(name)').order('scheduled_date')
      if (actor.roles.includes(ROLE_CODES.PICKUP_AGENT) && !actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r) || r === ROLE_CODES.CITY_MANAGER)) {
        q = q.eq('agent_id', actor.user.id)
      }
      const { data, error } = await q
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }
    if (method === 'POST') {
      const actor = await requireEmployee(req, res, 'pickups.create')
      if (!actor) return true
      const parsed = pickupAssignmentSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const { data: order } = await admin.from('orders').select('*').eq('id', parsed.data.orderId).single()
      if (!order) return fail(res, 'Order not found.', 404)
      const { data, error } = await admin.from('pickup_assignments').upsert({
        order_id: order.id,
        agent_id: parsed.data.agentId,
        assigned_by: actor.user.id,
        district_id: order.district_id,
        city_id: order.city_id,
        scheduled_date: parsed.data.scheduledDate,
        slot_label: parsed.data.slotLabel,
        status: 'ASSIGNED',
      }, { onConflict: 'order_id' }).select('*').single()
      if (error) return fail(res, error.message, 500)
      await admin.from('orders').update({ status: 'PICKUP_ASSIGNED' }).eq('id', order.id)
      return ok(res, data, 201)
    }
    if (method === 'PATCH') {
      const actor = await requireEmployee(req, res, 'pickups.edit')
      if (!actor) return true
      const body = await readJsonBody(req)
      const parsed = pickupEventSchema.safeParse(body)
      if (!parsed.success || !body?.id) return fail(res, 'Validation failed.', 400)
      const { data, error } = await admin.from('pickup_assignments').update({ status: parsed.data.status, failure_reason: parsed.data.failureReason || null }).eq('id', body.id).select('*').single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data)
    }
  }

  // 4. Inspections & Private Signed Upload URLs
  if (pathname === '/api/admin/inspections/upload-url' && method === 'POST') {
    const actor = await requireEmployee(req, res, ['inspections.edit', 'inspections.view'])
    if (!actor) return true
    const body = await readJsonBody(req)
    const bucket = process.env.INSPECTION_STORAGE_BUCKET || 'inspection-evidence'
    if (body?.action === 'download') {
      const { data, error } = await admin.storage.from(bucket).createSignedUrl(body.storagePath, 300)
      if (error) return fail(res, error.message, 500)
      return ok(res, { signedUrl: data.signedUrl })
    }
    const path = `orders/${body.orderId}/${body.photoType || 'other'}-${Date.now()}.jpg`
    const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path)
    if (error) return fail(res, error.message, 500)
    return ok(res, { bucket, path, uploadUrl: data.signedUrl, token: data.token })
  }

  if (pathname === '/api/admin/inspections') {
    if (method === 'GET') {
      const actor = await requireEmployee(req, res, 'inspections.view')
      if (!actor) return true
      let q = admin.from('inspections').select('*, orders(order_reference, customer_name, final_offer_price, device_models(name, brands(name)))').order('created_at', { ascending: false })
      if (actor.roles.includes(ROLE_CODES.INSPECTION_AGENT) && !actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))) {
        q = q.eq('inspector_id', actor.user.id)
      }
      const { data, error } = await q
      if (error) return fail(res, error.message, 500)
      return ok(res, (data || []).map((r) => ({ ...r, imei_masked: formatMaskedImeiFromLast4(r.imei_last4) })))
    }
    if (method === 'POST') {
      const actor = await requireEmployee(req, res, ['inspections.edit', 'inspections.approve'])
      if (!actor) return true
      const parsed = inspectionSubmitSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const input = parsed.data
      if (!isValidImei(input.imei)) return fail(res, 'Invalid 15-digit IMEI checksum.', 400)

      const { data: order } = await admin.from('orders').select('*, device_variants(id, model_id, base_price, min_price), device_models(id, brand_id)').eq('id', input.orderId).single()
      if (!order) return fail(res, 'Order not found.', 404)

      const [{ data: activeVersion }, { data: questions }] = await Promise.all([
        admin.from('pricing_versions').select('id').eq('status', 'active').single(),
        admin.from('assessment_questions').select('id, code, category, question_text, assessment_options(id, code, label, deduction_type, deduction_value)').eq('is_active', true),
      ])
      const { data: rules } = await admin.from('pricing_rules').select('*').eq('pricing_version_id', activeVersion.id).eq('is_active', true)

      const valuation = calculateServerValuation({
        variant: { id: order.device_variants.id, model_id: order.model_id, brand_id: order.device_models.brand_id, base_price: order.device_variants.base_price, min_price: order.device_variants.min_price },
        questions: questions || [],
        pricingRules: rules || [],
        answers: input.answers,
      })

      const { data: finalQuote } = await admin.from('quotations').insert({
        quote_reference: generateQuoteReference(),
        customer_id: order.customer_id,
        pricing_version_id: activeVersion.id,
        model_id: order.model_id,
        variant_id: order.variant_id,
        quote_type: 'FINAL_OFFER',
        base_price: valuation.base_price,
        total_deductions: valuation.total_deductions,
        final_amount: valuation.final_amount,
        answers_snapshot: input.answers,
        created_by: actor.user.id,
      }).select('*').single()

      const imeiHash = hashImei(input.imei)
      const imeiLast4 = input.imei.slice(-4)
      const { data: inspection, error } = await admin.from('inspections').upsert({
        order_id: order.id,
        inspector_id: actor.user.id,
        status: 'SUBMITTED',
        display_condition: input.displayCondition,
        body_condition: input.bodyCondition,
        battery_health_pct: input.batteryHealthPct,
        imei_verified: input.imeiVerified,
        imei_hash: imeiHash,
        imei_last4: imeiLast4,
        water_damage_detected: input.waterDamageDetected,
        repair_history_notes: input.repairHistoryNotes,
        internal_remarks: input.internalRemarks,
        generated_quotation_id: finalQuote.id,
        submitted_at: new Date().toISOString(),
      }, { onConflict: 'order_id' }).select('*').single()
      if (error) return fail(res, error.message, 500)

      await admin.from('orders').update({ status: 'OFFER_PENDING', final_quotation_id: finalQuote.id, final_offer_price: valuation.final_amount, imei_hash: imeiHash, imei_last4: imeiLast4 }).eq('id', order.id)
      await enqueueNotification({ userId: order.customer_id, title: `Final Offer Ready (${order.order_reference})`, body: `Final offer is INR ${valuation.final_amount}.` })
      return ok(res, { inspection, finalQuotation: finalQuote }, 201)
    }
  }

  // 5. Payments (Idempotent, duplicate-payout blocked)
  if (pathname === '/api/admin/payments') {
    if (method === 'GET') {
      const actor = await requireEmployee(req, res, 'payments.view')
      if (!actor) return true
      const { data, error } = await admin.from('payments').select('*, orders(order_reference, customer_name, status)').order('created_at', { ascending: false })
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }
    if (method === 'POST') {
      const actor = await requireEmployee(req, res, 'payments.create')
      if (!actor) return true
      const parsed = paymentInitiateSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const input = parsed.data
      const { data: dupKey } = await admin.from('payments').select('*').eq('idempotency_key', input.idempotencyKey).maybeSingle()
      if (dupKey) return ok(res, { payment: dupKey, duplicatePrevented: true })

      const { data: order } = await admin.from('orders').select('*').eq('id', input.orderId).single()
      if (!order || !['OFFER_ACCEPTED', 'PAYMENT_PENDING'].includes(order.status)) return fail(res, 'Order not eligible for payout.', 409)
      const { data: active } = await admin.from('payments').select('id').eq('order_id', order.id).in('status', ['PROCESSING', 'VERIFIED', 'PAID']).maybeSingle()
      if (active) return fail(res, 'Duplicate payout blocked for this order.', 409)

      const { data: payment, error } = await admin.from('payments').insert({
        order_id: order.id,
        customer_id: order.customer_id,
        amount: order.final_offer_price,
        method: input.method,
        beneficiary_name: input.beneficiaryName,
        beneficiary_masked_account: input.beneficiaryMaskedAccount,
        status: 'PROCESSING',
        gateway_payout_id: `PO-${Date.now().toString(36).toUpperCase()}`,
        idempotency_key: input.idempotencyKey,
        initiated_by: actor.user.id,
      }).select('*').single()
      if (error) return fail(res, error.message, 500)
      await admin.from('orders').update({ status: 'PAYMENT_PROCESSING' }).eq('id', order.id)
      return ok(res, { payment }, 201)
    }
  }

  // 6. Generic Admin Modules: Catalogue, Pricing, Locations, Customers, Employees, Roles, Inventory, Expenses, Reports, Support, CMS, Settings, Audit Logs
  const moduleTableMap = {
    '/api/admin/customers': { perm: 'customers.view', fn: () => admin.from('profiles').select('id, full_name, email, phone, created_at, orders(id)').eq('user_type', 'customer').order('created_at', { ascending: false }) },
    '/api/admin/inventory': { perm: 'inventory.view', fn: () => admin.from('inventory').select('*, orders(order_reference), device_models(name, brands(name)), device_variants(label)').order('acquired_at', { ascending: false }) },
    '/api/admin/expenses': { perm: 'finance.view', fn: () => admin.from('expenses').select('*').order('incurred_on', { ascending: false }) },
    '/api/admin/support': { perm: 'support.view', fn: () => admin.from('support_tickets').select('*, customer:profiles!support_tickets_customer_id_fkey(full_name, phone), support_messages(id, body, created_at)').order('updated_at', { ascending: false }) },
    '/api/admin/settings': { perm: 'settings.view', fn: () => admin.from('admin_settings').select('*').order('key') },
    '/api/admin/audit-logs': { perm: 'audit.view', fn: () => admin.from('audit_logs').select('*, actor:profiles(full_name, email)').order('created_at', { ascending: false }).limit(100) },
  }

  if (moduleTableMap[pathname] && method === 'GET') {
    const cfg = moduleTableMap[pathname]
    const actor = await requireEmployee(req, res, cfg.perm)
    if (!actor) return true
    const { data, error } = await cfg.fn()
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [])
  }

  if (pathname === '/api/admin/catalogue') {
    const resource = searchParams.get('resource') || 'brands'
    const map = { brands: 'brands', models: 'device_models', variants: 'device_variants', questions: 'assessment_questions' }
    if (method === 'GET') {
      const actor = await requireEmployee(req, res, 'catalogue.view')
      if (!actor) return true
      const table = map[resource] || 'brands'
      const sel = resource === 'models' ? '*, brands(name)' : resource === 'variants' ? '*, device_models(name, brands(name))' : resource === 'questions' ? '*, assessment_options(*)' : '*'
      const { data, error } = await admin.from(table).select(sel)
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }
    if (method === 'POST') {
      const actor = await requireEmployee(req, res, 'catalogue.create')
      if (!actor) return true
      const body = await readJsonBody(req)
      const table = map[body?.resource]
      if (!table) return fail(res, 'Invalid resource.', 400)
      const { data, error } = await admin.from(table).insert(body.payload).select('*').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: `CATALOGUE_CREATE_${body.resource.toUpperCase()}`, entityType: table, entityId: data.id, afterState: data, ipAddress: ip })
      return ok(res, data, 201)
    }
    if (method === 'PATCH') {
      const actor = await requireEmployee(req, res, 'catalogue.edit')
      if (!actor) return true
      const body = await readJsonBody(req)
      const table = map[body?.resource]
      const { data, error } = await admin.from(table).update(body.payload).eq('id', body.id).select('*').single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data)
    }
  }

  if (pathname === '/api/admin/pricing') {
    if (method === 'GET') {
      const actor = await requireEmployee(req, res, 'pricing.view')
      if (!actor) return true
      const [{ data: versions }, { data: rules }] = await Promise.all([
        admin.from('pricing_versions').select('*').order('version_number', { ascending: false }),
        admin.from('pricing_rules').select('*').order('priority'),
      ])
      return ok(res, { versions: versions || [], rules: rules || [] })
    }
    if (method === 'POST') {
      const actor = await requireEmployee(req, res, 'pricing.edit')
      if (!actor) return true
      const body = await readJsonBody(req)
      const { data: latest } = await admin.from('pricing_versions').select('version_number').order('version_number', { ascending: false }).limit(1).maybeSingle()
      const { data, error } = await admin.from('pricing_versions').insert({ version_number: (latest?.version_number || 0) + 1, name: body.name, notes: body.notes || '', status: 'draft', created_by: actor.user.id }).select('*').single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data, 201)
    }
    if (method === 'PATCH') {
      const actor = await requireEmployee(req, res, 'pricing.approve')
      if (!actor) return true
      const body = await readJsonBody(req)
      await admin.from('pricing_versions').update({ status: 'archived', effective_to: new Date().toISOString() }).eq('status', 'active')
      const { data, error } = await admin.from('pricing_versions').update({ status: 'active', effective_from: new Date().toISOString(), activated_by: actor.user.id, activated_at: new Date().toISOString() }).eq('id', body.versionId).select('*').single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data)
    }
  }

  if (pathname === '/api/admin/locations') {
    if (method === 'GET') {
      const actor = await requireEmployee(req, res, 'locations.view')
      if (!actor) return true
      const [{ data: states }, { data: districts }, { data: cities }, { data: pincodes }] = await Promise.all([
        admin.from('states').select('*').order('name'),
        admin.from('districts').select('*').order('launch_order'),
        admin.from('cities').select('*, districts(name)').order('name'),
        admin.from('pincodes').select('*, cities(name), districts(name)').order('code'),
      ])
      return ok(res, { states: states || [], districts: districts || [], cities: cities || [], pincodes: pincodes || [] })
    }
    if (method === 'POST' || method === 'PATCH') {
      const actor = await requireEmployee(req, res, 'locations.manage')
      if (!actor) return true
      const body = await readJsonBody(req)
      const tableMap = { states: 'states', districts: 'districts', cities: 'cities', pincodes: 'pincodes' }
      const table = tableMap[body?.resource]
      if (!table) return fail(res, 'Invalid location resource.', 400)
      const q = method === 'POST' ? admin.from(table).insert(body.payload).select('*').single() : admin.from(table).update(body.payload).eq('id', body.id).select('*').single()
      const { data, error } = await q
      if (error) return fail(res, error.message, 500)
      return ok(res, data, method === 'POST' ? 201 : 200)
    }
  }

  if (pathname === '/api/admin/employees' && method === 'GET') {
    const actor = await requireEmployee(req, res, 'employees.view')
    if (!actor) return true
    const { data, error } = await admin.from('profiles').select('id, full_name, email, phone, is_active, mfa_enforced, user_roles(roles(code, name)), user_city_assignments(districts(name), cities(name))').eq('user_type', 'employee')
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [])
  }

  if (pathname === '/api/admin/roles' && method === 'GET') {
    const actor = await requireEmployee(req, res, 'employees.view')
    if (!actor) return true
    const [{ data: roles }, { data: permissions }] = await Promise.all([
      admin.from('roles').select('*, role_permissions(permission_id, permissions(code))').order('name'),
      admin.from('permissions').select('*').order('module'),
    ])
    return ok(res, { roles: roles || [], permissions: permissions || [] })
  }

  if (pathname === '/api/admin/reports' && method === 'GET') {
    const format = searchParams.get('format') || 'json'
    const actor = await requireEmployee(req, res, format === 'csv' ? 'reports.export' : 'reports.view')
    if (!actor) return true
    const { data, error } = await admin.from('orders').select('order_reference, status, estimated_price, final_offer_price, pickup_date, created_at, districts(name), cities(name)').order('created_at', { ascending: false })
    if (error) return fail(res, error.message, 500)
    const rows = data || []
    if (format === 'csv') {
      const header = 'Order Ref,Status,District,City,Estimated INR,Final Offer INR,Pickup Date'
      const lines = rows.map((r) => [r.order_reference, r.status, r.districts?.name || '', r.cities?.name || '', r.estimated_price, r.final_offer_price ?? '', r.pickup_date].join(','))
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', 'attachment; filename="sorel-report.csv"')
      res.end([header, ...lines].join('\n'))
      return true
    }
    return ok(res, { totalOrders: rows.length, totalEstimated: rows.reduce((s, r) => s + Number(r.estimated_price || 0), 0), rows })
  }

  if (pathname === '/api/admin/cms') {
    const actor = await requireEmployee(req, res, 'cms.manage')
    if (!actor) return true
    const resource = searchParams.get('resource') || 'banners'
    const table = resource === 'faqs' ? 'faqs' : 'banners'
    if (method === 'GET') {
      const { data, error } = await admin.from(table).select('*').order('display_order')
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }
    if (method === 'POST') {
      const body = await readJsonBody(req)
      const { data, error } = await admin.from(body.resource === 'faqs' ? 'faqs' : 'banners').insert(body.payload).select('*').single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data, 201)
    }
  }

  if (pathname === '/api/admin/expenses' && method === 'POST') {
    const actor = await requireEmployee(req, res, 'finance.edit')
    if (!actor) return true
    const body = await readJsonBody(req)
    const { data, error } = await admin.from('expenses').insert({ ...body, recorded_by: actor.user.id }).select('*').single()
    if (error) return fail(res, error.message, 500)
    return ok(res, data, 201)
  }

  if (pathname === '/api/admin/inventory' && method === 'PATCH') {
    const actor = await requireEmployee(req, res, 'inventory.edit')
    if (!actor) return true
    const body = await readJsonBody(req)
    const { data, error } = await admin.from('inventory').update({ status: body.status, condition_grade: body.condition_grade }).eq('id', body.id).select('*').single()
    if (error) return fail(res, error.message, 500)
    return ok(res, data)
  }

  if (pathname === '/api/admin/settings' && method === 'PATCH') {
    const actor = await requireEmployee(req, res, 'settings.manage')
    if (!actor) return true
    const body = await readJsonBody(req)
    const { data, error } = await admin.from('admin_settings').upsert({ key: body.key, value: body.value, description: body.description, updated_by: actor.user.id }).select('*').single()
    if (error) return fail(res, error.message, 500)
    return ok(res, data)
  }

  return false
}
