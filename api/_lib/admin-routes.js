import {
  getAdminClient,
  requireEmployee,
  isServerSupabaseConfigured,
  ok,
  fail,
  readJsonBody,
  recordAudit,
  enqueueNotification,
  applyRateLimit,
  getIstTodayString,
} from './server.js'
import { handleAdminCatalogueAndNetwork } from './admin-catalogue-routes.js'
import {
  INSPECTION_BLOCKED_ORDER_STATUSES,
  INSPECTION_PRE_PICKUP_ORDER_STATUSES,
  INSPECTION_READY_ORDER_STATUSES,
  OFFER_ELIGIBLE_ORDER_STATUSES,
  validatePickupTransition,
  validateTransition,
} from '../../src/lib/order-state-machine.js'
import {
  GLOBAL_SCOPE_ROLES,
  ROLE_CODES,
  canAccessLocationScope,
  hasPermissionInSet,
} from '../../src/lib/rbac.js'
import {
  formatMaskedImeiFromLast4,
  getClientIpFromHeaders,
  hashImei,
  isValidImei,
  isValidUuid,
  sanitizePostgrestSearch,
} from '../../src/lib/security.js'
import {
  adminSupportUpdateSchema,
  inspectionAssignSchema,
  inspectionPhotoSaveSchema,
  inspectionSaveSchema,
  inspectionUploadUrlSchema,
  inventoryUpdateSchema,
  offerCreateSchema,
  orderStatusUpdateSchema,
  paymentRecordSchema,
  pickupAssignSchema,
  pickupUpdateSchema,
} from '../../src/lib/validation.js'

function checkPerm(actor, res, perm) {
  if (!hasPermissionInSet(actor.roles, actor.permissions, perm)) {
    fail(res, `Forbidden: Missing permission (${Array.isArray(perm) ? perm.join(' or ') : perm}).`, 403)
    return false
  }
  return true
}

function getDateRange(range, fromParam, toParam) {
  const now = new Date()
  if (range === 'today') {
    const d = now.toISOString().slice(0, 10)
    return { from: `${d}T00:00:00Z`, to: `${d}T23:59:59.999Z` }
  }
  if (range === 'week') {
    const start = new Date(now)
    start.setUTCDate(now.getUTCDate() - 6)
    return { from: `${start.toISOString().slice(0, 10)}T00:00:00Z`, to: now.toISOString() }
  }
  if (range === 'month') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    return { from: start.toISOString(), to: now.toISOString() }
  }
  return {
    from: fromParam ? `${fromParam}T00:00:00Z` : null,
    to: toParam ? `${toParam}T23:59:59.999Z` : null,
  }
}

function normalizeSingle(rel) {
  if (Array.isArray(rel)) return rel[0] || null
  return rel || null
}

function stripSensitiveInspectionFields(inspection) {
  if (!inspection) return null
  const safe = { ...inspection }
  delete safe.imei_hash
  return {
    ...safe,
    imei_masked: formatMaskedImeiFromLast4(safe.imei_last4),
  }
}

function canActorAccessOrder(actor, order, { pickup = null, inspection = null } = {}) {
  if (!order) return false
  if (actor.roles.includes(ROLE_CODES.SUPER_ADMIN)) return true
  const p = normalizeSingle(pickup)
  const insp = normalizeSingle(inspection)
  if (p && p.agent_id === actor.user.id) return true
  if (insp && insp.inspector_id === actor.user.id) return true
  return canAccessLocationScope({
    roles: actor.roles,
    cityAssignments: actor.cityAssignments,
    districtId: order.district_id,
    cityId: order.city_id,
  })
}

export async function handleAdminRoutes(req, res, pathname, searchParams) {
  const method = req.method
  const ip = getClientIpFromHeaders(req.headers)
  const admin = getAdminClient()

  // All /api/admin/* routes require an active authenticated employee account
  const actor = await requireEmployee(req, res, null)
  if (!actor) return true

  // Delegate Catalogue, Series, Pricing, Media Upload, and Service Network
  const delegated = await handleAdminCatalogueAndNetwork(req, res, pathname, searchParams, actor, admin, ip)
  if (delegated !== false) return true

  // --------------------------------------------------------------------------
  // 1. Metadata for Admin Filters & Global Search
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/meta' && method === 'GET') {
    const [{ data: districts }, { data: brands }, { data: states }] = await Promise.all([
      admin.from('districts').select('id, code, name, is_active').order('launch_order').order('name'),
      admin.from('brands').select('id, slug, name, is_active').is('deleted_at', null).order('display_order').order('name'),
      admin.from('states').select('id, code, name, is_active').order('name'),
    ])
    return ok(res, { districts: districts || [], brands: brands || [], states: states || [] })
  }

  // --------------------------------------------------------------------------
  // 2. Enterprise Dashboard (Prefers DB-side aggregate RPC; graceful fallback)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/dashboard' && method === 'GET') {
    if (!checkPerm(actor, res, 'dashboard.view')) return true
    const range = searchParams.get('range') || ''
    const { from, to } = getDateRange(range, searchParams.get('from'), searchParams.get('to'))
    const districtId = searchParams.get('districtId')

    const isGlobal = actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))
    let scopedDistrictIds = null
    if (!isGlobal) {
      scopedDistrictIds = actor.cityAssignments.map((a) => a.district_id).filter(Boolean)
      if (!scopedDistrictIds.length) {
        return ok(res, { kpis: {}, charts: {}, alerts: [], recentBookings: [] })
      }
      if (districtId && !scopedDistrictIds.includes(districtId)) {
        return fail(res, 'Forbidden: District outside your assigned territory.', 403)
      }
    }

    const effectiveDistrictIds = districtId ? [districtId] : scopedDistrictIds

    // Try PostgreSQL-side aggregation RPC first (Migration 0008) to avoid scanning all rows into Node
    const rpcRes = await admin.rpc('get_admin_dashboard_summary', {
      p_from: from,
      p_to: to,
      p_district_ids: effectiveDistrictIds,
    })

    if (!rpcRes.error && rpcRes.data) {
      return ok(res, { ...rpcRes.data, aggregatedInDb: true })
    }

    // Graceful fallback before Migration 0008 is applied (capped safely)
    let ordersQ = admin
      .from('orders')
      .select('id, order_reference, customer_name, status, estimated_price, actual_purchase_price, final_offer_price, brand_name_snapshot, model_name_snapshot, district_name_snapshot, city_name_snapshot, district_id, created_at')
      .order('created_at', { ascending: false })
      .limit(2000)

    if (from) ordersQ = ordersQ.gte('created_at', from)
    if (to) ordersQ = ordersQ.lte('created_at', to)
    if (effectiveDistrictIds) ordersQ = ordersQ.in('district_id', effectiveDistrictIds)

    const [
      { data: orders, error: oErr },
      { data: payments },
      { count: activePincodes },
      { count: activeBrands },
      { count: activeModels },
      { count: activeVariants },
      { count: activePickups },
    ] = await Promise.all([
      ordersQ,
      admin.from('payments').select('order_id, amount, status, created_at').limit(2000),
      admin.from('pincodes').select('id', { count: 'exact', head: true }).eq('is_serviceable', true),
      admin.from('brands').select('id', { count: 'exact', head: true }).eq('is_active', true).is('deleted_at', null),
      admin.from('device_models').select('id', { count: 'exact', head: true }).eq('is_active', true).is('deleted_at', null),
      admin.from('device_variants').select('id', { count: 'exact', head: true }).eq('is_active', true).is('deleted_at', null),
      admin.from('pickup_assignments').select('id', { count: 'exact', head: true }).in('status', ['ASSIGNED', 'SCHEDULED']),
    ])
    if (oErr) return fail(res, oErr.message, 500)

    const list = orders || []
    const todayStr = getIstTodayString()
    const count = (s) => list.filter((o) => s.includes(o.status)).length

    const orderIds = new Set(list.map((o) => o.id))
    const paidRows = (payments || []).filter((p) => p.status === 'PAID' && (orderIds.size === 0 || orderIds.has(p.order_id)))
    const pendingPayoutRows = (payments || []).filter((p) => ['PENDING', 'PROCESSING'].includes(p.status))
    const totalExpenditure = paidRows.reduce((s, p) => s + Number(p.amount || 0), 0)

    const byDayMap = new Map()
    const byStatusMap = new Map()
    const byDistrictMap = new Map()
    const byBrandMap = new Map()
    const byModelMap = new Map()

    for (const o of list) {
      const day = String(o.created_at || '').slice(0, 10)
      if (day) byDayMap.set(day, (byDayMap.get(day) || 0) + 1)
      byStatusMap.set(o.status, (byStatusMap.get(o.status) || 0) + 1)
      const d = o.district_name_snapshot || 'Unassigned'
      const dEntry = byDistrictMap.get(d) || { label: d, value: 0, completed: 0, spent: 0 }
      dEntry.value += 1
      if (['PURCHASE_COMPLETED', 'COMPLETED'].includes(o.status)) {
        dEntry.completed += 1
        dEntry.spent += Number(o.actual_purchase_price ?? o.final_offer_price ?? 0)
      }
      byDistrictMap.set(d, dEntry)

      const b = o.brand_name_snapshot || 'Other'
      byBrandMap.set(b, (byBrandMap.get(b) || 0) + 1)

      const m = o.model_name_snapshot || 'Other'
      byModelMap.set(m, (byModelMap.get(m) || 0) + 1)
    }

    const dailyTrends = Array.from(byDayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-14)
      .map(([label, value]) => ({ label: label.slice(5), value }))

    const statusDistribution = Array.from(byStatusMap.entries()).map(([label, value]) => ({ label, value }))
    const districtBreakdown = Array.from(byDistrictMap.values()).sort((a, b) => b.value - a.value)
    const topBrands = Array.from(byBrandMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label, value }))
    const topModels = Array.from(byModelMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label, value }))

    const newCount = count(['NEW_BOOKING', 'REQUESTED'])
    const pendInsp = count(['VISITED', 'PICKED_UP', 'INSPECTION_PENDING'])
    const pendPayout = count(['PAYMENT_PENDING', 'OFFER_ACCEPTED']) + pendingPayoutRows.length

    const alerts = []
    if (newCount > 0) alerts.push({ level: 'info', title: `${newCount} new booking(s) awaiting confirmation`, to: '/admin/orders' })
    if (pendInsp > 0) alerts.push({ level: 'warning', title: `${pendInsp} device(s) waiting for inspection`, to: '/admin/inspections' })
    if (pendPayout > 0) alerts.push({ level: 'warning', title: `${pendPayout} payout(s) pending completion`, to: '/admin/payments' })

    return ok(res, {
      kpis: {
        totalBookings: list.length,
        todaysBookings: list.filter((o) => String(o.created_at).startsWith(todayStr)).length,
        pendingBookings: newCount,
        confirmedBookings: count(['VISIT_PENDING', 'CONFIRMED']),
        scheduledPickups: count(['VISIT_SCHEDULED', 'PICKUP_ASSIGNED', 'PICKUP_SCHEDULED']) + (activePickups || 0),
        completedPickups: count(['VISITED', 'PICKED_UP', 'INSPECTION_COMPLETED', 'OFFER_SENT', 'OFFER_ACCEPTED', 'PAYMENT_PENDING', 'PAYMENT_COMPLETED', 'PURCHASE_COMPLETED', 'COMPLETED']),
        pendingInspections: pendInsp,
        completedOrders: count(['PURCHASE_COMPLETED', 'COMPLETED']),
        cancelledOrders: count(['CANCELLED', 'OFFER_REJECTED']),
        pendingPayouts: count(['PAYMENT_PENDING', 'OFFER_ACCEPTED']),
        completedPayouts: paidRows.length,
        totalExpenditure: Number(totalExpenditure.toFixed(2)),
        activePincodes: activePincodes || 0,
        activeBrands: activeBrands || 0,
        activeModels: activeModels || 0,
        activeVariants: activeVariants || 0,
      },
      charts: { dailyTrends, statusDistribution, districtBreakdown, topBrands, topModels },
      alerts,
      recentBookings: list.slice(0, 8),
      aggregatedInDb: false,
    })
  }

  // --------------------------------------------------------------------------
  // 3. ORDERS (Search, Filter, Sort, Pagination, Detail, Lifecycle, Offer, Payment)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/orders' && method === 'GET') {
    if (!checkPerm(actor, res, 'orders.view')) return true
    const page = Math.max(1, Number(searchParams.get('page') || 1))
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || 20)))
    const offset = (page - 1) * limit
    const search = sanitizePostgrestSearch(searchParams.get('search'))
    const status = searchParams.get('status')
    const districtId = searchParams.get('districtId')
    const brandId = searchParams.get('brandId')
    const sortBy = ['created_at', 'estimated_price', 'pickup_date', 'status'].includes(searchParams.get('sortBy'))
      ? searchParams.get('sortBy')
      : 'created_at'
    const sortAsc = searchParams.get('sortDir') === 'asc'
    const { from, to } = getDateRange(searchParams.get('range') || '', searchParams.get('from'), searchParams.get('to'))

    let q = admin
      .from('orders')
      .select(
        '*, device_models!inner(brand_id, name, series, image_url, brands(id, name)), device_variants(label), districts(name), cities(name), pincodes(code), pickup_assignments(id, agent_id, status, scheduled_date, slot_label, agent:profiles!pickup_assignments_agent_id_fkey(full_name)), inspections(id, status), payments(id, status, amount)',
        { count: 'exact' }
      )

    const isGlobal = actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))
    if (!isGlobal) {
      const assigned = actor.cityAssignments.map((a) => a.district_id).filter(Boolean)
      if (!assigned.length) return ok(res, { items: [], pagination: { page, limit, total: 0, totalPages: 1 } })
      q = q.in('district_id', assigned)
    }

    if (status) q = q.eq('status', status)
    if (districtId && isValidUuid(districtId)) q = q.eq('district_id', districtId)
    if (brandId && isValidUuid(brandId)) q = q.eq('device_models.brand_id', brandId)
    if (from) q = q.gte('created_at', from)
    if (to) q = q.lte('created_at', to)
    if (search) {
      q = q.or(
        `order_reference.ilike.%${search}%,customer_name.ilike.%${search}%,customer_phone.ilike.%${search}%,model_name_snapshot.ilike.%${search}%,pincode_snapshot.ilike.%${search}%`
      )
    }

    const { data, count, error } = await q.order(sortBy, { ascending: sortAsc }).range(offset, offset + limit - 1)
    if (error) return fail(res, error.message, 500)

    return ok(res, {
      items: data || [],
      pagination: { page, limit, total: count || 0, totalPages: Math.max(1, Math.ceil((count || 0) / limit)) },
    })
  }

  const detailMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/)
  if (detailMatch && method === 'GET') {
    if (!checkPerm(actor, res, ['orders.view', 'pickups.view', 'inspections.view'])) return true
    if (!isValidUuid(detailMatch[1])) return fail(res, 'Invalid booking ID.', 400)

    const { data: order, error } = await admin
      .from('orders')
      .select(
        '*, device_models(id, name, series, image_url, brands(id, name)), device_variants(id, label, ram_gb, storage_gb, base_price), districts(name), cities(name), pincodes(code, area_name), pickup_assignments(*, agent:profiles!pickup_assignments_agent_id_fkey(id, full_name, phone), assigned_by_profile:profiles!pickup_assignments_assigned_by_fkey(full_name), pickup_events(id, event_type, notes, created_at, actor:profiles!pickup_events_actor_id_fkey(full_name))), inspections(*, inspector:profiles!inspections_inspector_id_fkey(id, full_name), inspection_photos(id, photo_type, storage_path, created_at, uploader:profiles!inspection_photos_uploaded_by_fkey(full_name))), offers(*), payments(*), order_status_history(*), order_assessments(*, assessment_questions(code, question_text, category), assessment_options(label))'
      )
      .eq('id', detailMatch[1])
      .maybeSingle()

    if (error) return fail(res, error.message, 500)
    if (!order) return fail(res, 'Booking not found.', 404)

    const pickup = Array.isArray(order.pickup_assignments) ? order.pickup_assignments[0] : order.pickup_assignments
    const inspection = Array.isArray(order.inspections) ? order.inspections[0] : order.inspections

    if (!canActorAccessOrder(actor, order, { pickup, inspection })) {
      return fail(res, 'Forbidden: Outside your assigned service territory or assignment.', 403)
    }

    return ok(res, {
      ...order,
      pickup_assignments: pickup
        ? {
            ...pickup,
            pickup_events: (pickup.pickup_events || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
          }
        : null,
      inspections: inspection
        ? {
            ...stripSensitiveInspectionFields(inspection),
            inspection_photos: (inspection.inspection_photos || []).sort(
              (a, b) => new Date(b.created_at) - new Date(a.created_at)
            ),
          }
        : null,
      imei_masked: formatMaskedImeiFromLast4(order.imei_last4 || inspection?.imei_last4),
      offers: (order.offers || []).sort((a, b) => b.revision_number - a.revision_number),
      order_status_history: (order.order_status_history || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
      payments: (order.payments || [])
        .map((p) => ({ ...p, is_manual: p.gateway_provider === 'manual_admin_record' }))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
    })
  }

  const statusMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/status$/)
  if (statusMatch && method === 'PATCH') {
    if (!checkPerm(actor, res, ['orders.edit', 'orders.approve'])) return true
    if (!isValidUuid(statusMatch[1])) return fail(res, 'Invalid booking ID.', 400)
    const parsed = orderStatusUpdateSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { data: order } = await admin.from('orders').select('*').eq('id', statusMatch[1]).maybeSingle()
    if (!order) return fail(res, 'Booking not found.', 404)
    if (!canActorAccessOrder(actor, order)) {
      return fail(res, 'Forbidden: Outside your assigned service territory.', 403)
    }

    const check = validateTransition({
      fromStatus: order.status,
      toStatus: parsed.data.status,
      isAdmin: actor.roles.includes(ROLE_CODES.SUPER_ADMIN),
      actorPermissions: actor.permissions,
      reason: parsed.data.reason,
    })
    if (!check.valid) return fail(res, check.error, 409)

    const { data: updated, error } = await admin
      .from('orders')
      .update({
        status: parsed.data.status,
        ...(parsed.data.internalNotes !== undefined ? { internal_notes: parsed.data.internalNotes } : {}),
        ...(parsed.data.status === 'CANCELLED' ? { cancellation_reason: parsed.data.reason } : {}),
      })
      .eq('id', order.id)
      .select('*')
      .single()
    if (error) return fail(res, error.message, 500)

    if (parsed.data.status === 'PURCHASE_COMPLETED') {
      const { data: inv } = await admin
        .from('inventory')
        .upsert(
          {
            sku_code: `SRL-INV-${order.order_reference}`,
            order_id: order.id,
            model_id: order.model_id,
            variant_id: order.variant_id,
            imei_hash: order.imei_hash,
            imei_last4: order.imei_last4,
            acquired_price: order.actual_purchase_price ?? order.final_offer_price ?? order.estimated_price,
            condition_grade: 'B',
            status: 'ACQUIRED',
          },
          { onConflict: 'order_id' }
        )
        .select('id, sku_code')
        .single()
      if (inv) {
        await recordAudit({
          actorId: actor.user.id,
          actorRole: actor.roles[0],
          action: 'INVENTORY_ACQUIRED',
          entityType: 'inventory',
          entityId: inv.id,
          afterState: { order_id: order.id, sku_code: inv.sku_code },
          ipAddress: ip,
        })
      }
    }

    await admin.from('order_status_history').insert({
      order_id: order.id,
      from_status: order.status,
      to_status: parsed.data.status,
      actor_id: actor.user.id,
      actor_role: actor.roles[0],
      reason: parsed.data.reason || 'Status updated in Admin Portal',
    })
    await recordAudit({
      actorId: actor.user.id,
      actorRole: actor.roles[0],
      action: 'ORDER_STATUS_UPDATED',
      entityType: 'orders',
      entityId: order.id,
      beforeState: { status: order.status },
      afterState: { status: parsed.data.status, reason: parsed.data.reason },
      ipAddress: ip,
    })
    return ok(res, updated)
  }

  // Inspection Assignment (Create/Assign PENDING inspection to an authorized employee)
  const inspectionAssignMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/inspection\/assign$/)
  if (inspectionAssignMatch && method === 'POST') {
    if (!checkPerm(actor, res, ['inspections.create', 'inspections.approve', 'orders.edit'])) return true
    if (!isValidUuid(inspectionAssignMatch[1])) return fail(res, 'Invalid booking ID.', 400)
    const parsed = inspectionAssignSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const [{ data: order }, { data: inspector }, { data: existingInsp }] = await Promise.all([
      admin.from('orders').select('*').eq('id', inspectionAssignMatch[1]).maybeSingle(),
      admin.from('profiles').select('id, full_name, user_type, is_active').eq('id', parsed.data.inspectorId).maybeSingle(),
      admin.from('inspections').select('*').eq('order_id', inspectionAssignMatch[1]).maybeSingle(),
    ])
    if (!order) return fail(res, 'Booking not found.', 404)
    if (!canActorAccessOrder(actor, order, { inspection: existingInsp })) {
      return fail(res, 'Forbidden: Outside your assigned service territory.', 403)
    }
    if (INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status)) {
      return fail(res, `Cannot assign inspection for a booking in status ${order.status}.`, 409)
    }
    if (!inspector || inspector.user_type !== 'employee' || !inspector.is_active) {
      return fail(res, 'Selected inspector is not an active SOREĽ employee.', 400)
    }

    let inspection
    let err
    if (existingInsp) {
      const upd = await admin
        .from('inspections')
        .update({
          inspector_id: inspector.id,
          ...(parsed.data.notes ? { internal_remarks: parsed.data.notes } : {}),
        })
        .eq('id', existingInsp.id)
        .select('*')
        .single()
      inspection = upd.data
      err = upd.error
    } else {
      const ins = await admin
        .from('inspections')
        .insert({
          order_id: order.id,
          inspector_id: inspector.id,
          status: 'PENDING',
          internal_remarks: parsed.data.notes || null,
        })
        .select('*')
        .single()
      inspection = ins.data
      err = ins.error
    }
    if (err) return fail(res, err.message, 500)

    await recordAudit({
      actorId: actor.user.id,
      actorRole: actor.roles[0],
      action: existingInsp ? 'INSPECTION_REASSIGNED' : 'INSPECTION_ASSIGNED',
      entityType: 'inspections',
      entityId: inspection.id,
      afterState: { order_id: order.id, inspector_id: inspector.id, status: inspection.status },
      ipAddress: ip,
    })
    return ok(res, stripSensitiveInspectionFields(inspection), existingInsp ? 200 : 201)
  }

  // Inspection Save / Draft + Private Inspection Photo Management
  const inspectionMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/inspection$/)
  if (inspectionMatch && method === 'POST') {
    if (!checkPerm(actor, res, ['inspections.edit', 'orders.edit'])) return true
    if (!isValidUuid(inspectionMatch[1])) return fail(res, 'Invalid booking ID.', 400)
    const parsed = inspectionSaveSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) {
      const firstErr = parsed.error.issues?.[0]?.message || 'Validation failed.'
      return fail(res, firstErr, 400, parsed.error.flatten())
    }

    const [{ data: order }, { data: existingInsp }] = await Promise.all([
      admin.from('orders').select('*').eq('id', inspectionMatch[1]).maybeSingle(),
      admin.from('inspections').select('*').eq('order_id', inspectionMatch[1]).maybeSingle(),
    ])
    if (!order) return fail(res, 'Booking not found.', 404)
    if (!canActorAccessOrder(actor, order, { inspection: existingInsp })) {
      return fail(res, 'Forbidden: Outside your assigned service territory or assignment.', 403)
    }
    if (INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status)) {
      return fail(res, `Cannot modify inspection once booking is in status ${order.status}.`, 409)
    }

    const input = parsed.data
    const targetStatus = input.status || 'SUBMITTED'
    if (['VERIFIED', 'REJECTED'].includes(targetStatus)) {
      if (!checkPerm(actor, res, ['inspections.approve', 'orders.approve'])) return true
    }

    const isSubmitting = targetStatus === 'SUBMITTED' || targetStatus === 'VERIFIED'
    if (isSubmitting && INSPECTION_PRE_PICKUP_ORDER_STATUSES.has(order.status)) {
      return fail(
        res,
        'Mark the pickup as collected (Device Collected / VISITED) before submitting the physical inspection. You can still save a draft.',
        409
      )
    }

    let imeiHash = existingInsp?.imei_hash ?? order.imei_hash
    let imeiLast4 = existingInsp?.imei_last4 ?? order.imei_last4
    if (input.imei) {
      if (!isValidImei(input.imei)) {
        return fail(res, 'Invalid 15-digit IMEI number (checksum verification failed).', 400)
      }
      imeiHash = hashImei(input.imei)
      imeiLast4 = input.imei.slice(-4)
    }

    const payload = {
      order_id: order.id,
      inspector_id: existingInsp?.inspector_id || actor.user.id,
      status: targetStatus,
      display_condition: input.displayCondition ? input.displayCondition.trim() : null,
      body_condition: input.bodyCondition ? input.bodyCondition.trim() : null,
      battery_health_pct: input.batteryHealthPct ?? null,
      functionality_findings: input.functionalityFindings || {},
      repair_history_notes: input.repairHistoryNotes || '',
      water_damage_detected: Boolean(input.waterDamageDetected),
      imei_verified: Boolean(input.imeiVerified),
      imei_hash: imeiHash,
      imei_last4: imeiLast4,
      internal_remarks: input.internalRemarks || '',
      submitted_at: isSubmitting ? (existingInsp?.submitted_at || new Date().toISOString()) : (existingInsp?.submitted_at || null),
    }

    const { data: inspection, error } = await admin
      .from('inspections')
      .upsert(payload, { onConflict: 'order_id' })
      .select('*')
      .single()
    if (error) return fail(res, error.message, 500)

    const shouldAdvance = isSubmitting && INSPECTION_READY_ORDER_STATUSES.has(order.status)
    await admin
      .from('orders')
      .update({
        imei_hash: imeiHash,
        imei_last4: imeiLast4,
        ...(shouldAdvance ? { status: 'INSPECTION_COMPLETED' } : {}),
      })
      .eq('id', order.id)

    if (shouldAdvance) {
      await admin.from('order_status_history').insert({
        order_id: order.id,
        from_status: order.status,
        to_status: 'INSPECTION_COMPLETED',
        actor_id: actor.user.id,
        actor_role: actor.roles[0],
        reason: targetStatus === 'VERIFIED' ? 'Physical inspection verified' : 'Physical inspection submitted',
      })
    }
    const actionMap = {
      IN_PROGRESS: 'INSPECTION_DRAFT_SAVED',
      SUBMITTED: 'INSPECTION_SUBMITTED',
      VERIFIED: 'INSPECTION_VERIFIED',
      REJECTED: 'INSPECTION_REJECTED',
    }
    await recordAudit({
      actorId: actor.user.id,
      actorRole: actor.roles[0],
      action: actionMap[targetStatus] || 'INSPECTION_SAVED',
      entityType: 'inspections',
      entityId: inspection.id,
      afterState: { order_id: order.id, status: inspection.status, imei_masked: formatMaskedImeiFromLast4(imeiLast4) },
      ipAddress: ip,
    })
    return ok(res, stripSensitiveInspectionFields(inspection), existingInsp ? 200 : 201)
  }

  const inspectionPhotosMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/inspection\/photos$/)
  if (inspectionPhotosMatch) {
    const orderId = inspectionPhotosMatch[1]
    if (!isValidUuid(orderId)) return fail(res, 'Invalid booking ID.', 400)

    if (method === 'POST') {
      if (!checkPerm(actor, res, ['inspections.edit', 'orders.edit'])) return true
      const parsed = inspectionPhotoSaveSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

      const expectedPrefix = `orders/${orderId}/`
      if (!parsed.data.storagePath.startsWith(expectedPrefix) || parsed.data.storagePath.includes('..')) {
        return fail(res, 'Invalid inspection photo storage path for this booking.', 400)
      }

      const [{ data: order }, { data: existingInsp }] = await Promise.all([
        admin.from('orders').select('*').eq('id', orderId).maybeSingle(),
        admin.from('inspections').select('id, inspector_id, status').eq('order_id', orderId).maybeSingle(),
      ])
      if (!order) return fail(res, 'Booking not found.', 404)
      if (!canActorAccessOrder(actor, order, { inspection: existingInsp })) {
        return fail(res, 'Forbidden: Outside your assigned service territory or assignment.', 403)
      }
      if (INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status)) {
        return fail(res, `Cannot attach inspection photos once booking is in status ${order.status}.`, 409)
      }

      // Ensure an inspections row exists so photos can be attached even before full form submission
      let inspection = existingInsp
      if (!inspection) {
        const { data: created, error: cErr } = await admin
          .from('inspections')
          .insert({
            order_id: orderId,
            inspector_id: actor.user.id,
            status: 'IN_PROGRESS',
          })
          .select('id, inspector_id, status')
          .single()
        if (cErr) return fail(res, cErr.message, 500)
        inspection = created
      }

      const bucket = process.env.INSPECTION_STORAGE_BUCKET || 'inspection-evidence'
      const { data: photo, error: pErr } = await admin
        .from('inspection_photos')
        .insert({
          inspection_id: inspection.id,
          order_id: orderId,
          storage_bucket: bucket,
          storage_path: parsed.data.storagePath,
          photo_type: parsed.data.photoType,
          uploaded_by: actor.user.id,
        })
        .select('id, photo_type, storage_path, created_at')
        .single()
      if (pErr) return fail(res, pErr.message, 500)

      await recordAudit({
        actorId: actor.user.id,
        actorRole: actor.roles[0],
        action: 'INSPECTION_PHOTO_ATTACHED',
        entityType: 'inspection_photos',
        entityId: photo.id,
        afterState: { order_id: orderId, photo_type: photo.photo_type },
        ipAddress: ip,
      })
      return ok(res, photo, 201)
    }

    if (method === 'DELETE') {
      if (!checkPerm(actor, res, ['inspections.edit', 'orders.edit'])) return true
      const photoId = searchParams.get('photoId')
      if (!photoId || !isValidUuid(photoId)) return fail(res, 'Valid photoId required.', 400)

      const [{ data: photo }, { data: order }, { data: existingInsp }] = await Promise.all([
        admin
          .from('inspection_photos')
          .select('id, order_id, storage_bucket, storage_path')
          .eq('id', photoId)
          .eq('order_id', orderId)
          .maybeSingle(),
        admin.from('orders').select('id, status, district_id, city_id').eq('id', orderId).maybeSingle(),
        admin.from('inspections').select('id, inspector_id').eq('order_id', orderId).maybeSingle(),
      ])
      if (!photo) return fail(res, 'Inspection photo not found.', 404)
      if (!order) return fail(res, 'Booking not found.', 404)
      if (!canActorAccessOrder(actor, order, { inspection: existingInsp })) {
        return fail(res, 'Forbidden: Not authorized to delete photos for this booking.', 403)
      }
      if (INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status)) {
        return fail(res, `Cannot delete inspection photos once booking is in status ${order.status}.`, 409)
      }

      const { error: rmErr } = await admin.storage
        .from(photo.storage_bucket || process.env.INSPECTION_STORAGE_BUCKET || 'inspection-evidence')
        .remove([photo.storage_path])
      if (rmErr) {
        return fail(res, `Could not remove private file from storage: ${rmErr.message}`, 500)
      }

      const { error } = await admin.from('inspection_photos').delete().eq('id', photo.id)
      if (error) return fail(res, error.message, 500)

      await recordAudit({
        actorId: actor.user.id,
        actorRole: actor.roles[0],
        action: 'INSPECTION_PHOTO_DELETED',
        entityType: 'inspection_photos',
        entityId: photo.id,
        afterState: { order_id: orderId },
        ipAddress: ip,
      })
      return ok(res, { deleted: true })
    }
  }

  const offerMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/offer$/)
  if (offerMatch && method === 'POST') {
    if (!checkPerm(actor, res, ['orders.approve', 'inspections.approve', 'orders.edit'])) return true
    if (!isValidUuid(offerMatch[1])) return fail(res, 'Invalid booking ID.', 400)
    const parsed = offerCreateSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { data: order } = await admin.from('orders').select('*').eq('id', offerMatch[1]).maybeSingle()
    if (!order) return fail(res, 'Booking not found.', 404)
    if (!canActorAccessOrder(actor, order)) {
      return fail(res, 'Forbidden: Outside your assigned service territory.', 403)
    }
    if (INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status)) {
      return fail(res, `Cannot issue or revise an offer in status ${order.status}.`, 409)
    }
    if (!OFFER_ELIGIBLE_ORDER_STATUSES.has(order.status)) {
      return fail(
        res,
        'Complete and submit physical inspection before sending a final offer.',
        409
      )
    }

    const { data: existingOffers } = await admin
      .from('offers')
      .select('revision_number')
      .eq('order_id', order.id)
      .order('revision_number', { ascending: false })
    const nextRevision = ((existingOffers || [])[0]?.revision_number || 0) + 1
    await admin.from('offers').update({ status: 'SUPERSEDED' }).eq('order_id', order.id).eq('status', 'SENT')

    const { data: offer, error } = await admin
      .from('offers')
      .insert({
        order_id: order.id,
        revision_number: nextRevision,
        estimated_price_snapshot: order.estimated_price,
        offered_price: parsed.data.offeredPrice,
        currency: 'INR',
        status: 'SENT',
        notes: parsed.data.notes || '',
        created_by: actor.user.id,
      })
      .select('*')
      .single()
    if (error) return fail(res, error.message, 500)

    await admin
      .from('orders')
      .update({
        status: 'OFFER_SENT',
        actual_purchase_price: parsed.data.offeredPrice,
        final_offer_price: parsed.data.offeredPrice,
        customer_offer_response: 'PENDING',
      })
      .eq('id', order.id)

    await admin.from('order_status_history').insert({
      order_id: order.id,
      from_status: order.status,
      to_status: 'OFFER_SENT',
      actor_id: actor.user.id,
      actor_role: actor.roles[0],
      reason: `Offer revision #${nextRevision} sent: INR ${parsed.data.offeredPrice}`,
    })
    await Promise.all([
      recordAudit({
        actorId: actor.user.id,
        actorRole: actor.roles[0],
        action: nextRevision > 1 ? 'OFFER_REVISED' : 'OFFER_SENT',
        entityType: 'offers',
        entityId: offer.id,
        afterState: { order_id: order.id, revision: nextRevision, offered_price: parsed.data.offeredPrice },
        ipAddress: ip,
      }),
      enqueueNotification({
        userId: order.customer_id,
        title: `Final Offer Ready (${order.order_reference})`,
        body: `Actual inspected offer: INR ${parsed.data.offeredPrice} (Revision #${nextRevision}). Sign in to accept or reject.`,
      }),
    ])
    return ok(res, { offer }, 201)
  }

  const paymentMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/payment$/)
  if (paymentMatch && method === 'POST') {
    if (!checkPerm(actor, res, ['payments.create', 'payments.approve'])) return true
    if (!isValidUuid(paymentMatch[1])) return fail(res, 'Invalid booking ID.', 400)
    const parsed = paymentRecordSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
    const input = parsed.data

    const { data: order } = await admin.from('orders').select('*').eq('id', paymentMatch[1]).maybeSingle()
    if (!order) return fail(res, 'Booking not found.', 404)
    if (!['OFFER_ACCEPTED', 'PAYMENT_PENDING', 'PAYMENT_COMPLETED'].includes(order.status)) {
      return fail(res, `Payment requires customer offer acceptance first (current: ${order.status}).`, 409)
    }

    const idempotencyKey = input.idempotencyKey || `manual-pay:${order.id}:${input.transactionReference}`
    const { data: dupKey } = await admin.from('payments').select('*').eq('idempotency_key', idempotencyKey).maybeSingle()
    if (dupKey) return ok(res, { payment: dupKey, duplicatePrevented: true })

    const { data: existingPaid } = await admin.from('payments').select('id').eq('order_id', order.id).eq('status', 'PAID').maybeSingle()
    if (existingPaid) return fail(res, 'Duplicate payment blocked: a completed payment already exists for this order.', 409)

    const now = new Date().toISOString()
    const { data: payment, error } = await admin
      .from('payments')
      .insert({
        order_id: order.id,
        customer_id: order.customer_id,
        amount: input.amount,
        currency: 'INR',
        method: input.method,
        beneficiary_name: input.beneficiaryName || order.customer_name,
        beneficiary_masked_account: input.beneficiaryMaskedAccount || '',
        status: input.status,
        gateway_provider: 'manual_admin_record',
        gateway_reference: input.transactionReference,
        payment_date: input.paymentDate,
        remarks: input.remarks,
        idempotency_key: idempotencyKey,
        initiated_by: actor.user.id,
        verified_by: input.status === 'PAID' ? actor.user.id : null,
        recorded_by: actor.user.id,
        paid_at: input.status === 'PAID' ? now : null,
      })
      .select('*')
      .single()
    if (error) return fail(res, error.message, 500)

    const nextStatus = input.status === 'PAID' ? (input.completePurchase ? 'PURCHASE_COMPLETED' : 'PAYMENT_COMPLETED') : 'PAYMENT_PENDING'
    if (nextStatus !== order.status) {
      await admin.from('orders').update({ status: nextStatus }).eq('id', order.id)
      await admin.from('order_status_history').insert({
        order_id: order.id,
        from_status: order.status,
        to_status: nextStatus,
        actor_id: actor.user.id,
        actor_role: actor.roles[0],
        reason: `Manual payment ${input.status} (${input.method} / Ref: ${input.transactionReference})`,
      })
    }
    if (nextStatus === 'PURCHASE_COMPLETED') {
      const { data: inv } = await admin
        .from('inventory')
        .upsert(
          {
            sku_code: `SRL-INV-${order.order_reference}`,
            order_id: order.id,
            model_id: order.model_id,
            variant_id: order.variant_id,
            imei_hash: order.imei_hash,
            imei_last4: order.imei_last4,
            acquired_price: input.amount,
            condition_grade: 'B',
            status: 'ACQUIRED',
          },
          { onConflict: 'order_id' }
        )
        .select('id, sku_code')
        .single()
      if (inv) {
        await recordAudit({
          actorId: actor.user.id,
          actorRole: actor.roles[0],
          action: 'INVENTORY_ACQUIRED',
          entityType: 'inventory',
          entityId: inv.id,
          afterState: { order_id: order.id, sku_code: inv.sku_code, acquired_price: input.amount },
          ipAddress: ip,
        })
      }
    }
    await recordAudit({
      actorId: actor.user.id,
      actorRole: actor.roles[0],
      action: 'MANUAL_PAYMENT_RECORDED',
      entityType: 'payments',
      entityId: payment.id,
      afterState: { order_id: order.id, amount: input.amount, method: input.method, status: input.status, ref: input.transactionReference },
      ipAddress: ip,
    })
    return ok(res, { payment: { ...payment, is_manual: true }, orderStatus: nextStatus }, 201)
  }

  // --------------------------------------------------------------------------
  // 4. PICKUPS (Full Search/Filter, Assignment/Reassignment, Reschedule, Events)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/pickups') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'pickups.view')) return true
      const status = searchParams.get('status')
      const districtId = searchParams.get('districtId')
      const agentId = searchParams.get('agentId')
      const date = searchParams.get('date')
      const search = sanitizePostgrestSearch(searchParams.get('search'))

      let q = admin
        .from('pickup_assignments')
        .select(
          '*, orders!inner(id, order_reference, customer_name, customer_phone, status, model_name_snapshot, brand_name_snapshot, city_name_snapshot, district_name_snapshot, pincode_snapshot, address_snapshot), agent:profiles!pickup_assignments_agent_id_fkey(id, full_name, phone), assigned_by_profile:profiles!pickup_assignments_assigned_by_fkey(full_name), districts(name), cities(name), pickup_events(id, event_type, notes, created_at, actor:profiles!pickup_events_actor_id_fkey(full_name))'
        )
        .order('scheduled_date', { ascending: true })
        .order('created_at', { ascending: false })
        .limit(200)

      const isGlobal = actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))
      if (actor.roles.includes(ROLE_CODES.PICKUP_AGENT) && !isGlobal && !actor.roles.includes(ROLE_CODES.CITY_MANAGER)) {
        q = q.eq('agent_id', actor.user.id)
      } else if (!isGlobal) {
        const assignedDistricts = actor.cityAssignments.map((a) => a.district_id).filter(Boolean)
        if (!assignedDistricts.length) return ok(res, { items: [], agents: [], assignableOrders: [], slots: [] })
        q = q.in('district_id', assignedDistricts)
      }

      if (status) q = q.eq('status', status)
      if (districtId && isValidUuid(districtId)) q = q.eq('district_id', districtId)
      if (agentId && isValidUuid(agentId)) q = q.eq('agent_id', agentId)
      if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) q = q.eq('scheduled_date', date)

      const [{ data: pickups, error }, { data: employees }, { data: openOrders }, { data: slots }] = await Promise.all([
        q,
        admin
          .from('profiles')
          .select('id, full_name, phone, user_roles:user_roles!user_roles_user_id_fkey(is_active, roles(code, name))')
          .eq('user_type', 'employee')
          .eq('is_active', true)
          .order('full_name'),
        admin
          .from('orders')
          .select('id, order_reference, customer_name, model_name_snapshot, city_name_snapshot, district_name_snapshot, pickup_date, pickup_slot_id, pickup_slot_label, status')
          .in('status', ['NEW_BOOKING', 'VISIT_PENDING', 'VISIT_SCHEDULED'])
          .order('pickup_date', { ascending: true })
          .limit(100),
        admin.from('pickup_slots').select('id, city_id, label, start_time, end_time').eq('is_active', true).order('start_time'),
      ])
      if (error) return fail(res, error.message, 500)

      let items = (pickups || []).map((p) => ({
        ...p,
        pickup_events: (p.pickup_events || []).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
      }))
      if (search) {
        const needle = search.toLowerCase()
        items = items.filter(
          (p) =>
            String(p.orders?.order_reference || '').toLowerCase().includes(needle) ||
            String(p.orders?.customer_name || '').toLowerCase().includes(needle) ||
            String(p.orders?.customer_phone || '').toLowerCase().includes(needle) ||
            String(p.orders?.city_name_snapshot || '').toLowerCase().includes(needle) ||
            String(p.agent?.full_name || '').toLowerCase().includes(needle)
        )
      }

      const eligibleRoles = new Set(['super_admin', 'operations_admin', 'city_manager', 'pickup_agent'])
      const agents = (employees || [])
        .filter((e) => (e.user_roles || []).some((ur) => ur.is_active && eligibleRoles.has(ur.roles?.code)))
        .map((e) => ({
          id: e.id,
          full_name: e.full_name,
          phone: e.phone,
          roles: (e.user_roles || []).filter((ur) => ur.is_active).map((ur) => ur.roles?.name).filter(Boolean),
        }))

      const seenSlotLabels = new Set()
      const uniqueSlots = (slots || []).filter((s) => {
        const k = `${s.city_id || 'global'}:${s.label}`
        if (seenSlotLabels.has(k)) return false
        seenSlotLabels.add(k)
        return true
      })

      return ok(res, {
        items,
        agents,
        assignableOrders: openOrders || [],
        slots: uniqueSlots,
      })
    }

    if (method === 'POST') {
      if (!checkPerm(actor, res, 'pickups.create')) return true
      const parsed = pickupAssignSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const input = parsed.data

      const [{ data: order }, { data: agent }] = await Promise.all([
        admin.from('orders').select('*').eq('id', input.orderId).maybeSingle(),
        admin.from('profiles').select('id, full_name, user_type, is_active').eq('id', input.agentId).maybeSingle(),
      ])
      if (!order) return fail(res, 'Booking not found.', 404)
      if (['CANCELLED', 'PURCHASE_COMPLETED', 'COMPLETED'].includes(order.status)) {
        return fail(res, `Cannot assign pickup for a booking in status ${order.status}.`, 409)
      }
      if (!canActorAccessOrder(actor, order)) {
        return fail(res, 'Forbidden: Booking is outside your assigned service territory.', 403)
      }
      if (!agent || agent.user_type !== 'employee' || !agent.is_active) {
        return fail(res, 'Selected agent is not an active SOREĽ employee.', 400)
      }

      const scheduledDate = input.scheduledDate || order.pickup_date
      let slotLabel = input.slotLabel || order.pickup_slot_label
      let slotId = input.pickupSlotId || order.pickup_slot_id
      if (input.pickupSlotId) {
        const { data: slotRec } = await admin.from('pickup_slots').select('id, label, is_active').eq('id', input.pickupSlotId).eq('is_active', true).maybeSingle()
        if (!slotRec) return fail(res, 'Selected pickup slot is not active.', 400)
        slotLabel = slotRec.label
        slotId = slotRec.id
      }

      const { data: existingPickup } = await admin.from('pickup_assignments').select('id, agent_id, status').eq('order_id', order.id).maybeSingle()
      const isReassign = Boolean(existingPickup)

      const { data, error } = await admin
        .from('pickup_assignments')
        .upsert(
          {
            order_id: order.id,
            agent_id: agent.id,
            assigned_by: actor.user.id,
            district_id: order.district_id,
            city_id: order.city_id,
            scheduled_date: scheduledDate,
            slot_label: slotLabel,
            status: 'SCHEDULED',
            failure_reason: null,
          },
          { onConflict: 'order_id' }
        )
        .select('*')
        .single()
      if (error) return fail(res, error.message, 500)

      await admin.from('pickup_events').insert({
        pickup_assignment_id: data.id,
        order_id: order.id,
        event_type: isReassign ? 'REASSIGNED' : 'ASSIGNED',
        notes: `${isReassign ? 'Reassigned' : 'Assigned'} to ${agent.full_name} for ${scheduledDate} (${slotLabel}). ${input.notes || ''}`.trim(),
        actor_id: actor.user.id,
      })

      const shouldUpdateOrderStatus = ['NEW_BOOKING', 'VISIT_PENDING'].includes(order.status)
      await admin
        .from('orders')
        .update({
          pickup_date: scheduledDate,
          pickup_slot_id: slotId,
          pickup_slot_label: slotLabel,
          ...(shouldUpdateOrderStatus ? { status: 'VISIT_SCHEDULED' } : {}),
        })
        .eq('id', order.id)

      if (shouldUpdateOrderStatus) {
        await admin.from('order_status_history').insert({
          order_id: order.id,
          from_status: order.status,
          to_status: 'VISIT_SCHEDULED',
          actor_id: actor.user.id,
          actor_role: actor.roles[0],
          reason: `Pickup scheduled with ${agent.full_name} for ${scheduledDate} · ${slotLabel}`,
        })
      }

      await recordAudit({
        actorId: actor.user.id,
        actorRole: actor.roles[0],
        action: isReassign ? 'PICKUP_REASSIGNED' : 'PICKUP_ASSIGNED',
        entityType: 'pickup_assignments',
        entityId: data.id,
        afterState: { order_id: order.id, agent_id: agent.id, scheduled_date: scheduledDate, slot_label: slotLabel },
        ipAddress: ip,
      })
      return ok(res, data, 201)
    }

    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'pickups.edit')) return true
      const parsed = pickupUpdateSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const input = parsed.data

      const { data: current } = await admin
        .from('pickup_assignments')
        .select('*, orders(*)')
        .eq('id', input.id)
        .maybeSingle()
      if (!current) return fail(res, 'Pickup assignment not found.', 404)

      if (!canActorAccessOrder(actor, current.orders, { pickup: current })) {
        return fail(res, 'Forbidden: You cannot modify this pickup assignment.', 403)
      }

      // Prevent conflicting stale overwrites when client supplies expectedUpdatedAt
      if (input.expectedUpdatedAt && current.updated_at && input.expectedUpdatedAt !== current.updated_at) {
        return fail(res, 'Conflict: This pickup was updated by someone else. Refresh and try again.', 409)
      }

      const targetStatus = input.status || current.status
      const reason = input.failureReason || input.notes || ''
      const check = validatePickupTransition({ fromStatus: current.status, toStatus: targetStatus, reason })
      if (!check.valid) return fail(res, check.error, 409)

      const patch = { status: targetStatus }
      if (input.agentId && input.agentId !== current.agent_id) {
        if (!checkPerm(actor, res, 'pickups.create')) return true
        const { data: newAgent } = await admin.from('profiles').select('id, is_active, user_type').eq('id', input.agentId).maybeSingle()
        if (!newAgent || !newAgent.is_active || newAgent.user_type !== 'employee') {
          return fail(res, 'Selected agent is not an active employee.', 400)
        }
        patch.agent_id = input.agentId
      }

      let slotIdForOrder = current.orders?.pickup_slot_id
      if (input.scheduledDate) patch.scheduled_date = input.scheduledDate
      if (input.pickupSlotId) {
        const { data: slotRec } = await admin.from('pickup_slots').select('id, label, is_active').eq('id', input.pickupSlotId).eq('is_active', true).maybeSingle()
        if (!slotRec) return fail(res, 'Selected pickup slot is not active.', 400)
        patch.slot_label = slotRec.label
        slotIdForOrder = slotRec.id
      } else if (input.slotLabel) {
        patch.slot_label = input.slotLabel
      }

      if (targetStatus === 'RESCHEDULED') {
        patch.rescheduled_count = (current.rescheduled_count || 0) + 1
      }
      if (targetStatus === 'PICKED_UP') {
        patch.picked_up_at = new Date().toISOString()
      }
      if (['FAILED', 'CANCELLED'].includes(targetStatus)) {
        patch.failure_reason = reason
      }

      const { data: updated, error } = await admin
        .from('pickup_assignments')
        .update(patch)
        .eq('id', current.id)
        .select('*')
        .single()
      if (error) return fail(res, error.message, 500)

      await admin.from('pickup_events').insert({
        pickup_assignment_id: current.id,
        order_id: current.order_id,
        event_type: targetStatus,
        notes: reason || `Pickup updated to ${targetStatus}`,
        actor_id: actor.user.id,
      })

      // Sync linked order status & schedule cleanly
      const orderPatch = {}
      if (patch.scheduled_date) orderPatch.pickup_date = patch.scheduled_date
      if (patch.slot_label) {
        orderPatch.pickup_slot_label = patch.slot_label
        orderPatch.pickup_slot_id = slotIdForOrder
      }
      let newOrderStatus = null
      if (targetStatus === 'PICKED_UP' && ['NEW_BOOKING', 'VISIT_PENDING', 'VISIT_SCHEDULED'].includes(current.orders?.status)) {
        newOrderStatus = 'VISITED'
        orderPatch.status = 'VISITED'
      }
      if (Object.keys(orderPatch).length > 0) {
        await admin.from('orders').update(orderPatch).eq('id', current.order_id)
      }
      if (newOrderStatus) {
        await admin.from('order_status_history').insert({
          order_id: current.order_id,
          from_status: current.orders.status,
          to_status: newOrderStatus,
          actor_id: actor.user.id,
          actor_role: actor.roles[0],
          reason: input.notes || 'Device collected during pickup visit',
        })
      }

      await recordAudit({
        actorId: actor.user.id,
        actorRole: actor.roles[0],
        action: 'PICKUP_UPDATED',
        entityType: 'pickup_assignments',
        entityId: current.id,
        beforeState: { status: current.status, scheduled_date: current.scheduled_date },
        afterState: patch,
        ipAddress: ip,
      })
      return ok(res, updated)
    }
  }

  // --------------------------------------------------------------------------
  // 5. INSPECTIONS & SECURE PRIVATE EVIDENCE SIGNED URLS
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/inspections' && method === 'GET') {
    if (!checkPerm(actor, res, 'inspections.view')) return true
    const status = searchParams.get('status')
    const search = sanitizePostgrestSearch(searchParams.get('search'))

    const isGlobal = actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))
    const isInspectorOnly =
      actor.roles.includes(ROLE_CODES.INSPECTION_AGENT) &&
      !isGlobal &&
      !actor.roles.includes(ROLE_CODES.CITY_MANAGER)
    const assignedDistricts = isGlobal ? null : actor.cityAssignments.map((a) => a.district_id).filter(Boolean)

    if (!isGlobal && !isInspectorOnly && (!assignedDistricts || !assignedDistricts.length)) {
      return ok(res, {
        items: [],
        pendingOrders: [],
        inspectors: [],
        counts: { readyToInspect: 0, prePickup: 0, pending: 0, inProgress: 0, submitted: 0, verified: 0, rejected: 0 },
      })
    }

    let q = admin
      .from('inspections')
      .select(
        '*, orders!inner(id, order_reference, customer_name, customer_phone, estimated_price, actual_purchase_price, status, district_id, city_id, brand_name_snapshot, model_name_snapshot, variant_label_snapshot, city_name_snapshot, district_name_snapshot, pickup_date, pickup_slot_label), inspector:profiles!inspections_inspector_id_fkey(id, full_name), inspection_photos(id, photo_type)'
      )
      .order('updated_at', { ascending: false })
      .limit(200)

    if (isInspectorOnly) {
      q = q.eq('inspector_id', actor.user.id)
    } else if (assignedDistricts) {
      q = q.in('orders.district_id', assignedDistricts)
    }
    if (status) q = q.eq('status', status)

    // Also fetch orders waiting for inspection so VISITED/PICKED_UP bookings never disappear!
    let pendingOrdersPromise = Promise.resolve({ data: [], error: null })
    if (!isInspectorOnly) {
      let pq = admin
        .from('orders')
        .select(
          'id, order_reference, customer_name, customer_phone, estimated_price, status, district_id, city_id, brand_name_snapshot, model_name_snapshot, variant_label_snapshot, city_name_snapshot, district_name_snapshot, pickup_date, pickup_slot_label, updated_at, inspections(id, status, inspector_id)'
        )
        .in('status', [...INSPECTION_READY_ORDER_STATUSES, ...INSPECTION_PRE_PICKUP_ORDER_STATUSES])
        .order('updated_at', { ascending: false })
        .limit(150)
      if (assignedDistricts) {
        pq = pq.in('district_id', assignedDistricts)
      }
      pendingOrdersPromise = pq
    }

    const inspectorsPromise = admin
      .from('profiles')
      .select('id, full_name, email, user_roles:user_roles!user_roles_user_id_fkey(is_active, roles(code, name))')
      .eq('user_type', 'employee')
      .eq('is_active', true)
      .order('full_name')

    const [{ data, error }, { data: candidateOrders, error: pendErr }, { data: employeeRows }] = await Promise.all([
      q,
      pendingOrdersPromise,
      inspectorsPromise,
    ])
    if (error) return fail(res, error.message, 500)
    if (pendErr) return fail(res, pendErr.message, 500)

    let list = (data || []).map((r) => ({
      ...stripSensitiveInspectionFields(r),
      photo_count: (r.inspection_photos || []).length,
    }))

    // All non-finalized orders without an existing inspections row (or still awaiting start)
    let pendingOrders = (candidateOrders || [])
      .filter((o) => {
        const insp = normalizeSingle(o.inspections)
        return !insp || ['PENDING', 'IN_PROGRESS'].includes(insp.status)
      })
      .map((o) => {
        const insp = normalizeSingle(o.inspections)
        return {
          ...o,
          inspection_id: insp?.id || null,
          inspection_status: insp?.status || null,
          inspector_id: insp?.inspector_id || null,
          stage: INSPECTION_READY_ORDER_STATUSES.has(o.status) ? 'ready_for_inspection' : 'pre_pickup',
        }
      })

    if (search) {
      const needle = search.toLowerCase()
      list = list.filter(
        (r) =>
          String(r.orders?.order_reference || '').toLowerCase().includes(needle) ||
          String(r.orders?.customer_name || '').toLowerCase().includes(needle) ||
          String(r.orders?.model_name_snapshot || '').toLowerCase().includes(needle)
      )
      pendingOrders = pendingOrders.filter(
        (o) =>
          String(o.order_reference || '').toLowerCase().includes(needle) ||
          String(o.customer_name || '').toLowerCase().includes(needle) ||
          String(o.model_name_snapshot || '').toLowerCase().includes(needle)
      )
    }

    const inspectors = (employeeRows || [])
      .map((e) => ({
        id: e.id,
        full_name: e.full_name,
        email: e.email,
        roles: (e.user_roles || []).filter((ur) => ur.is_active && ur.roles?.code).map((ur) => ur.roles.code),
      }))
      .filter((e) =>
        e.roles.some((r) => ['super_admin', 'operations_admin', 'city_manager', 'inspection_agent'].includes(r))
      )

    const counts = {
      readyToInspect: pendingOrders.filter((o) => o.stage === 'ready_for_inspection').length,
      prePickup: pendingOrders.filter((o) => o.stage === 'pre_pickup').length,
      pending: list.filter((r) => r.status === 'PENDING').length,
      inProgress: list.filter((r) => r.status === 'IN_PROGRESS').length,
      submitted: list.filter((r) => r.status === 'SUBMITTED').length,
      verified: list.filter((r) => r.status === 'VERIFIED').length,
      rejected: list.filter((r) => r.status === 'REJECTED').length,
    }

    return ok(res, { items: list, pendingOrders, inspectors, counts })
  }

  if (pathname === '/api/admin/inspections/upload-url' && method === 'POST') {
    if (!(await applyRateLimit(res, admin, `insp-upload:${actor.user.id}`, { limit: 40, windowMs: 60_000 }))) return true
    const parsed = inspectionUploadUrlSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Invalid upload request.', 400, parsed.error.flatten())

    const input = parsed.data
    const bucket = process.env.INSPECTION_STORAGE_BUCKET || 'inspection-evidence'

    if (input.action === 'download') {
      if (!checkPerm(actor, res, ['inspections.view', 'inspections.edit'])) return true
      // Verify the photo exists in inspection_photos AND actor is authorized for that order!
      let photoQ = admin.from('inspection_photos').select('id, order_id, storage_bucket, storage_path, orders!inner(district_id, city_id), inspections(inspector_id)')
      if (input.photoId) photoQ = photoQ.eq('id', input.photoId)
      else photoQ = photoQ.eq('storage_path', input.storagePath)
      const { data: photo } = await photoQ.maybeSingle()

      if (!photo) return fail(res, 'Inspection photo not found.', 404)
      if (!canActorAccessOrder(actor, normalizeSingle(photo.orders), { inspection: normalizeSingle(photo.inspections) })) {
        return fail(res, 'Forbidden: Not authorized to view this inspection photo.', 403)
      }

      const { data, error } = await admin.storage
        .from(photo.storage_bucket || bucket)
        .createSignedUrl(photo.storage_path, 120)
      if (error) return fail(res, error.message, 500)
      return ok(res, { signedUrl: data.signedUrl, expiresInSeconds: 120 })
    }

    // Upload signed URL
    if (!checkPerm(actor, res, ['inspections.edit', 'orders.edit'])) return true
    const [{ data: order }, { data: existingInsp }] = await Promise.all([
      admin.from('orders').select('id, status, district_id, city_id').eq('id', input.orderId).maybeSingle(),
      admin.from('inspections').select('id, inspector_id').eq('order_id', input.orderId).maybeSingle(),
    ])
    if (!order) return fail(res, 'Order not found.', 404)
    if (!canActorAccessOrder(actor, order, { inspection: existingInsp })) {
      return fail(res, 'Forbidden: Outside your assigned service territory or assignment.', 403)
    }
    if (INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status)) {
      return fail(res, `Cannot upload inspection photos once booking is in status ${order.status}.`, 409)
    }

    const extMap = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
    const ext = extMap[input.contentType] || 'jpg'
    const rand = Math.random().toString(36).slice(2, 8)
    const path = `orders/${order.id}/${input.photoType}-${Date.now()}-${rand}.${ext}`
    const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path)
    if (error) return fail(res, error.message, 500)
    return ok(res, { bucket, path, uploadUrl: data.signedUrl, token: data.token })
  }

  // --------------------------------------------------------------------------
  // 6. CUSTOMERS (Fixed PGRST201 support_tickets -> profiles ambiguity!)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/customers' && method === 'GET') {
    if (!checkPerm(actor, res, 'customers.view')) return true
    const search = sanitizePostgrestSearch(searchParams.get('search'))
    const page = Math.max(1, Number(searchParams.get('page') || 1))
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || 50)))
    const offset = (page - 1) * limit

    let q = admin
      .from('profiles')
      .select(
        'id, full_name, email, phone, is_active, created_at, orders(id, order_reference, status, estimated_price, actual_purchase_price, created_at), support_tickets:support_tickets!support_tickets_customer_id_fkey(id, ticket_number, status)',
        { count: 'exact' }
      )
      .eq('user_type', 'customer')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })

    if (search) {
      q = q.or(`full_name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`)
    }
    const { data, count, error } = await q.range(offset, offset + limit - 1)
    if (error) return fail(res, error.message, 500)
    return ok(res, {
      items: data || [],
      pagination: { page, limit, total: count || 0, totalPages: Math.max(1, Math.ceil((count || 0) / limit)) },
    })
  }

  // --------------------------------------------------------------------------
  // 7. INVENTORY (Validated & Audited)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/inventory') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'inventory.view')) return true
      const status = searchParams.get('status')
      let q = admin
        .from('inventory')
        .select('*, orders(order_reference, customer_name, estimated_price, actual_purchase_price, brand_name_snapshot, model_name_snapshot, variant_label_snapshot), device_models(name, brands(name)), device_variants(label)')
        .order('acquired_at', { ascending: false })
        .limit(200)
      if (status) q = q.eq('status', status)
      const { data, error } = await q
      if (error) return fail(res, error.message, 500)
      return ok(res, (data || []).map((item) => ({ ...item, imei_masked: formatMaskedImeiFromLast4(item.imei_last4) })))
    }
    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'inventory.edit')) return true
      const parsed = inventoryUpdateSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const { id, ...patch } = parsed.data
      const { data: before } = await admin.from('inventory').select('status, condition_grade, storage_location, refurbishment_cost').eq('id', id).maybeSingle()
      if (!before) return fail(res, 'Inventory record not found.', 404)

      const { data, error } = await admin.from('inventory').update(patch).eq('id', id).select('*').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({
        actorId: actor.user.id,
        actorRole: actor.roles[0],
        action: 'INVENTORY_UPDATED',
        entityType: 'inventory',
        entityId: id,
        beforeState: before,
        afterState: patch,
        ipAddress: ip,
      })
      return ok(res, data)
    }
  }

  // --------------------------------------------------------------------------
  // 8. FINANCE: Payments, Payouts, Expenses, Reports, CSV Export
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/payments' && method === 'GET') {
    if (!checkPerm(actor, res, 'payments.view')) return true
    const { data, error } = await admin
      .from('payments')
      .select('*, orders(order_reference, customer_name, status, model_name_snapshot), recorder:profiles!payments_recorded_by_fkey(full_name)')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) return fail(res, error.message, 500)
    return ok(res, (data || []).map((p) => ({ ...p, is_manual: p.gateway_provider === 'manual_admin_record' })))
  }

  if (pathname === '/api/admin/expenses') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'finance.view')) return true
      const { data, error } = await admin.from('expenses').select('*, districts(name)').order('incurred_on', { ascending: false }).limit(200)
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }
    if (method === 'POST') {
      if (!checkPerm(actor, res, 'finance.edit')) return true
      const body = await readJsonBody(req)
      if (!body?.description?.trim() || Number(body.amount) < 0) {
        return fail(res, 'Valid description and non-negative amount required.', 400)
      }
      const { data, error } = await admin
        .from('expenses')
        .insert({
          category: body.category || 'operations',
          description: body.description.trim(),
          amount: Number(body.amount || 0),
          incurred_on: body.incurred_on || getIstTodayString(),
          district_id: body.district_id || null,
          recorded_by: actor.user.id,
        })
        .select('*')
        .single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'EXPENSE_RECORDED', entityType: 'expenses', entityId: data.id, afterState: data, ipAddress: ip })
      return ok(res, data, 201)
    }
  }

  if (pathname === '/api/admin/export' && method === 'GET') {
    if (!(await applyRateLimit(res, admin, `export:${actor.user.id}`, { limit: 10, windowMs: 60_000 }))) return true
    if (!checkPerm(actor, res, ['reports.export', 'orders.view'])) return true
    const type = searchParams.get('type') || 'bookings'
    const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`

    if (type === 'pincodes') {
      const { data, error } = await admin.from('pincodes').select('code, area_name, is_serviceable, cities(name), districts(name)').order('code')
      if (error) return fail(res, error.message, 500)
      const header = 'Pincode,Area,City,District,Serviceable'
      const lines = (data || []).map((p) => [p.code, p.area_name, p.cities?.name, p.districts?.name, p.is_serviceable ? 'Yes' : 'No'].map(csvCell).join(','))
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store, private')
      res.setHeader('Content-Disposition', 'attachment; filename="sorel-pincodes.csv"')
      res.end([header, ...lines].join('\n'))
      return true
    }

    let exportQ = admin
      .from('orders')
      .select('order_reference, customer_name, customer_phone, customer_email, brand_name_snapshot, model_name_snapshot, variant_label_snapshot, estimated_price, actual_purchase_price, customer_offer_response, district_name_snapshot, city_name_snapshot, pincode_snapshot, status, created_at')
      .order('created_at', { ascending: false })
      .limit(5000)

    const isGlobal = actor.roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))
    if (!isGlobal) {
      const assigned = actor.cityAssignments.map((a) => a.district_id).filter(Boolean)
      if (!assigned.length) return fail(res, 'No assigned territory for export.', 403)
      exportQ = exportQ.in('district_id', assigned)
    }

    const { data, error } = await exportQ
    if (error) return fail(res, error.message, 500)
    const header = 'Booking Ref,Customer,Phone,Email,Brand,Model,Variant,Estimated INR,Actual Offer INR,Offer Response,District,City,Pincode,Status,Created At'
    const lines = (data || []).map((r) => [r.order_reference, r.customer_name, r.customer_phone, r.customer_email, r.brand_name_snapshot, r.model_name_snapshot, r.variant_label_snapshot, r.estimated_price, r.actual_purchase_price, r.customer_offer_response, r.district_name_snapshot, r.city_name_snapshot, r.pincode_snapshot, r.status, r.created_at].map(csvCell).join(','))
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store, private')
    res.setHeader('Content-Disposition', 'attachment; filename="sorel-bookings.csv"')
    res.end([header, ...lines].join('\n'))
    return true
  }

  // --------------------------------------------------------------------------
  // 9. TEAM: Employees (Fixed PGRST201 user_roles -> profiles ambiguity!) & Roles
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/employees') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'employees.view')) return true
      const { data, error } = await admin
        .from('profiles')
        .select(
          'id, full_name, email, phone, is_active, mfa_enforced, created_at, user_roles:user_roles!user_roles_user_id_fkey(id, is_active, roles(id, code, name)), user_city_assignments(id, district_id, city_id, districts(name), cities(name))'
        )
        .eq('user_type', 'employee')
        .order('created_at', { ascending: false })
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }
    if (method === 'POST') {
      if (!checkPerm(actor, res, 'employees.manage')) return true
      const body = await readJsonBody(req)
      if (body?.action === 'assign_role') {
        if (!isValidUuid(body.userId) || !isValidUuid(body.roleId)) {
          return fail(res, 'Valid employee and role IDs are required.', 400)
        }
        const { data, error } = await admin
          .from('user_roles')
          .upsert({ user_id: body.userId, role_id: body.roleId, assigned_by: actor.user.id, is_active: true }, { onConflict: 'user_id,role_id' })
          .select('*')
          .single()
        if (error) return fail(res, error.message, 500)
        await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'EMPLOYEE_ROLE_ASSIGNED', entityType: 'user_roles', entityId: data.id, afterState: data, ipAddress: ip })
        return ok(res, data, 201)
      }
      if (body?.action === 'assign_city') {
        if (!isValidUuid(body.userId) || !isValidUuid(body.districtId)) {
          return fail(res, 'Valid employee and district IDs are required.', 400)
        }
        if (body.cityId && !isValidUuid(body.cityId)) {
          return fail(res, 'Valid city ID is required.', 400)
        }
        const cityId = body.cityId || null
        let existingQ = admin
          .from('user_city_assignments')
          .select('*')
          .eq('user_id', body.userId)
          .eq('district_id', body.districtId)
        existingQ = cityId ? existingQ.eq('city_id', cityId) : existingQ.is('city_id', null)
        const { data: existingAssign } = await existingQ.maybeSingle()
        if (existingAssign) return ok(res, existingAssign, 200)
        const { data, error } = await admin
          .from('user_city_assignments')
          .insert({ user_id: body.userId, district_id: body.districtId, city_id: cityId })
          .select('*')
          .single()
        if (error) return fail(res, error.message, 500)
        await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'EMPLOYEE_TERRITORY_ASSIGNED', entityType: 'user_city_assignments', entityId: data.id, afterState: data, ipAddress: ip })
        return ok(res, data, 201)
      }
      if (!body?.email || !body?.full_name) return fail(res, 'Email and full name are required.', 400)
      const { data: invited, error: invErr } = await admin.auth.admin.inviteUserByEmail(body.email, {
        data: { full_name: body.full_name, user_type: 'employee' },
      })
      if (invErr) return fail(res, invErr.message, 500)
      const uid = invited.user.id
      await admin.from('profiles').upsert({ id: uid, full_name: body.full_name, email: body.email, phone: body.phone || null, user_type: 'employee', is_active: true })
      if (body.role_id) await admin.from('user_roles').upsert({ user_id: uid, role_id: body.role_id, assigned_by: actor.user.id, is_active: true }, { onConflict: 'user_id,role_id' })
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'EMPLOYEE_INVITED', entityType: 'profiles', entityId: uid, afterState: { email: body.email }, ipAddress: ip })
      return ok(res, { id: uid, email: body.email }, 201)
    }
    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'employees.manage')) return true
      const body = await readJsonBody(req)
      if (!body?.id || !isValidUuid(body.id)) return fail(res, 'Valid employee ID required.', 400)
      if (body.id === actor.user.id && body.is_active === false) {
        return fail(res, 'You cannot deactivate your own active admin account.', 409)
      }
      const { data, error } = await admin.from('profiles').update({ is_active: Boolean(body.is_active) }).eq('id', body.id).select('*').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'EMPLOYEE_STATUS_UPDATED', entityType: 'profiles', entityId: body.id, afterState: { is_active: Boolean(body.is_active) }, ipAddress: ip })
      return ok(res, data)
    }
  }

  if (pathname === '/api/admin/roles') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'employees.view')) return true
      const [{ data: roles }, { data: permissions }] = await Promise.all([
        admin.from('roles').select('*, role_permissions(permission_id, permissions(id, code, module, action))').order('name'),
        admin.from('permissions').select('*').order('module').order('action'),
      ])
      return ok(res, { roles: roles || [], permissions: permissions || [] })
    }
    if (method === 'PATCH') {
      if (!actor.roles.includes(ROLE_CODES.SUPER_ADMIN)) return fail(res, 'Only Super Admin can modify role permissions.', 403)
      const body = await readJsonBody(req)
      await admin.from('role_permissions').delete().eq('role_id', body.roleId)
      if (Array.isArray(body.permissionIds) && body.permissionIds.length > 0) {
        const { error } = await admin.from('role_permissions').insert(body.permissionIds.map((pid) => ({ role_id: body.roleId, permission_id: pid })))
        if (error) return fail(res, error.message, 500)
      }
      await recordAudit({ actorId: actor.user.id, actorRole: 'super_admin', action: 'ROLE_PERMISSIONS_UPDATED', entityType: 'roles', entityId: body.roleId, ipAddress: ip })
      return ok(res, { updated: true })
    }
  }

  // --------------------------------------------------------------------------
  // 10. CMS & SUPPORT TICKETS (Disambiguated Relationships, Replies & Assignment)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/cms') {
    if (!checkPerm(actor, res, 'cms.manage')) return true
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
    if (method === 'PATCH') {
      const body = await readJsonBody(req)
      const { data, error } = await admin.from(body.resource === 'faqs' ? 'faqs' : 'banners').update(body.payload).eq('id', body.id).select('*').single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data)
    }
    if (method === 'DELETE') {
      const id = searchParams.get('id')
      if (!id || !isValidUuid(id)) return fail(res, 'Valid record ID required.', 400)
      const { error } = await admin.from(table).delete().eq('id', id)
      if (error) return fail(res, error.message, 500)
      return ok(res, { deleted: true })
    }
  }

  if (pathname === '/api/admin/support') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'support.view')) return true
      const status = searchParams.get('status')
      const priority = searchParams.get('priority')
      const search = sanitizePostgrestSearch(searchParams.get('search'))

      let q = admin
        .from('support_tickets')
        .select(
          '*, customer:profiles!support_tickets_customer_id_fkey(id, full_name, email, phone), assignee:profiles!support_tickets_assigned_to_fkey(id, full_name, email), orders(id, order_reference, status, model_name_snapshot), support_messages(id, body, is_internal, created_at, sender:profiles!support_messages_sender_id_fkey(id, full_name, user_type))'
        )
        .order('updated_at', { ascending: false })
        .limit(150)

      if (status) q = q.eq('status', status)
      if (priority) q = q.eq('priority', priority)

      const [{ data: tickets, error }, { data: staff }] = await Promise.all([
        q,
        admin
          .from('profiles')
          .select('id, full_name, email')
          .eq('user_type', 'employee')
          .eq('is_active', true)
          .order('full_name'),
      ])
      if (error) return fail(res, error.message, 500)

      let items = (tickets || []).map((t) => ({
        ...t,
        support_messages: (t.support_messages || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
      }))
      if (search) {
        const needle = search.toLowerCase()
        items = items.filter(
          (t) =>
            String(t.ticket_number || '').toLowerCase().includes(needle) ||
            String(t.subject || '').toLowerCase().includes(needle) ||
            String(t.customer?.full_name || '').toLowerCase().includes(needle) ||
            String(t.customer?.phone || '').toLowerCase().includes(needle) ||
            String(t.orders?.order_reference || '').toLowerCase().includes(needle)
        )
      }

      return ok(res, { items, staff: staff || [] })
    }

    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'support.edit')) return true
      const parsed = adminSupportUpdateSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const input = parsed.data

      const { data: ticket } = await admin.from('support_tickets').select('*').eq('id', input.ticketId).maybeSingle()
      if (!ticket) return fail(res, 'Support ticket not found.', 404)

      if (input.replyBody?.trim()) {
        const { error: msgErr } = await admin.from('support_messages').insert({
          ticket_id: ticket.id,
          sender_id: actor.user.id,
          is_internal: Boolean(input.isInternal),
          body: input.replyBody.trim(),
        })
        if (msgErr) return fail(res, msgErr.message, 500)

        if (!input.isInternal) {
          await enqueueNotification({
            userId: ticket.customer_id,
            title: `Support Update (${ticket.ticket_number})`,
            body: input.replyBody.trim().slice(0, 180),
          })
        }
      }

      const patch = {}
      if (input.status) patch.status = input.status
      if (input.priority) patch.priority = input.priority
      if (input.assignedTo !== undefined) {
        if (input.assignedTo !== null) {
          const { data: emp } = await admin.from('profiles').select('id').eq('id', input.assignedTo).eq('user_type', 'employee').eq('is_active', true).maybeSingle()
          if (!emp) return fail(res, 'Selected assignee is not an active employee.', 400)
        }
        patch.assigned_to = input.assignedTo
      } else if (!ticket.assigned_to && (input.status || input.replyBody?.trim())) {
        patch.assigned_to = actor.user.id
      }

      if (Object.keys(patch).length > 0) {
        const { error: uErr } = await admin.from('support_tickets').update(patch).eq('id', ticket.id)
        if (uErr) return fail(res, uErr.message, 500)
      }

      await recordAudit({
        actorId: actor.user.id,
        actorRole: actor.roles[0],
        action: 'SUPPORT_TICKET_UPDATED',
        entityType: 'support_tickets',
        entityId: ticket.id,
        afterState: { ...patch, replied: Boolean(input.replyBody?.trim()), isInternal: Boolean(input.isInternal) },
        ipAddress: ip,
      })
      return ok(res, { updated: true })
    }
  }

  if (pathname === '/api/admin/settings') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'settings.view')) return true
      const { data, error } = await admin.from('admin_settings').select('*').order('key')
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }
    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'settings.manage')) return true
      const body = await readJsonBody(req)
      if (!body?.key) return fail(res, 'Setting key is required.', 400)
      const { data, error } = await admin
        .from('admin_settings')
        .upsert({
          key: body.key,
          value: body.value,
          description: body.description,
          is_public: Boolean(body.is_public),
          updated_by: actor.user.id,
        })
        .select('*')
        .single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'SETTING_UPDATED', entityType: 'admin_settings', entityId: body.key, afterState: data, ipAddress: ip })
      return ok(res, data)
    }
  }

  // --------------------------------------------------------------------------
  // 11. SYSTEM: Audit Logs & System Health
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/audit-logs' && method === 'GET') {
    if (!checkPerm(actor, res, 'audit.view')) return true
    const entityType = searchParams.get('entityType')
    let q = admin
      .from('audit_logs')
      .select('*, actor:profiles!audit_logs_actor_id_fkey(full_name, email)')
      .order('created_at', { ascending: false })
      .limit(150)
    if (entityType) q = q.eq('entity_type', entityType)
    const { data, error } = await q
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [])
  }

  if (pathname === '/api/admin/system-health' && method === 'GET') {
    const start = Date.now()
    const { error: dbErr } = await admin.from('states').select('id').limit(1)
    const latencyMs = Date.now() - start
    const { data: buckets } = await admin.storage.listBuckets()
    return ok(res, {
      database: dbErr ? 'error' : 'connected',
      dbLatencyMs: latencyMs,
      supabaseConfigured: isServerSupabaseConfigured(),
      buckets: (buckets || []).map((b) => ({ name: b.name, public: b.public })),
      cloudinaryConfigured: Boolean(process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET),
      paymentWebhookConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET),
      smsProviderConfigured: Boolean(process.env.SMS_PROVIDER_API_KEY),
      upstashRateLimitConfigured: Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN),
      turnstileConfigured: Boolean(process.env.TURNSTILE_SECRET_KEY),
      timestamp: new Date().toISOString(),
    })
  }

  return false
}
