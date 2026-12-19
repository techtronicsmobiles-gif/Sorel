import {
  getAdminClient,
  getActorFromRequest,
  isServerSupabaseConfigured,
  ok,
  fail,
  readJsonBody,
  readRawBody,
  recordAudit,
  enqueueNotification,
} from './server.js'
import { calculateServerValuation, generateQuoteReference, generateOrderReference } from '../../src/lib/pricing.js'
import { validateTransition } from '../../src/lib/order-state-machine.js'
import { canAccessLocationScope, hasPermissionInSet } from '../../src/lib/rbac.js'
import {
  checkRateLimit,
  formatMaskedImeiFromLast4,
  getClientIpFromHeaders,
  verifyOtpHash,
  verifyWebhookSignature,
} from '../../src/lib/security.js'
import {
  bookingRequestSchema,
  indianPhoneSchema,
  offerResponseSchema,
  quotationRequestSchema,
} from '../../src/lib/validation.js'

export async function handlePublicAndCustomerRoutes(req, res, pathname, searchParams) {
  const method = req.method
  const ip = getClientIpFromHeaders(req.headers)

  // 1. Live Database Health Check (HTTP 200 when DB operational, HTTP 503 when unavailable)
  if (pathname === '/api/health' && method === 'GET') {
    const configured = isServerSupabaseConfigured()
    if (!configured) {
      return fail(res, 'Database is not configured.', 503, {
        service: 'SOREĽ Platform API',
        status: 'unavailable',
        database: 'not_configured',
        timestamp: new Date().toISOString(),
      })
    }

    try {
      const admin = getAdminClient()
      const { error } = await admin.from('states').select('id').limit(1)
      if (error) {
        return fail(res, 'Database is not reachable or schema is not initialized.', 503, {
          service: 'SOREĽ Platform API',
          status: 'unavailable',
          database: 'unreachable',
          code: error.code || 'DB_ERROR',
          timestamp: new Date().toISOString(),
        })
      }
      return ok(res, {
        service: 'SOREĽ Platform API',
        status: 'healthy',
        database: 'connected',
        timestamp: new Date().toISOString(),
      })
    } catch {
      return fail(res, 'Database health check failed.', 503, {
        service: 'SOREĽ Platform API',
        status: 'unavailable',
        database: 'error',
        timestamp: new Date().toISOString(),
      })
    }
  }

  // 2. Payment Gateway Webhook (HMAC-SHA256 verified)
  if (pathname === '/api/webhooks/payments' && method === 'POST') {
    const rawBody = await readRawBody(req)
    const sig = req.headers['x-sorel-signature'] || req.headers['x-razorpay-signature'] || ''
    if (!verifyWebhookSignature(rawBody, sig)) {
      return fail(res, 'Invalid webhook signature.', 401)
    }
    const admin = getAdminClient()
    if (!admin) return fail(res, 'Database not configured.', 503)

    let payload
    try {
      payload = JSON.parse(rawBody)
    } catch {
      return fail(res, 'Invalid JSON payload.', 400)
    }

    const payoutId = payload?.payout_id || payload?.payload?.payout?.entity?.id
    const eventType = payload?.event || ''
    const utr = payload?.utr || payload?.payload?.payout?.entity?.utr || null
    if (!payoutId) return fail(res, 'Missing payout_id.', 400)

    const { data: payment } = await admin
      .from('payments')
      .select('*, orders(id, order_reference, status)')
      .eq('gateway_payout_id', payoutId)
      .maybeSingle()

    if (!payment) return fail(res, 'Payment record not found.', 404)
    if (payment.status === 'PAID') return ok(res, { received: true, alreadyProcessed: true })

    const now = new Date().toISOString()
    if (eventType === 'payout.processed' || eventType === 'payment.paid') {
      await admin
        .from('payments')
        .update({ status: 'PAID', gateway_reference: utr || payment.gateway_reference, webhook_verified_at: now, paid_at: now })
        .eq('id', payment.id)

      if (payment.orders && payment.orders.status !== 'COMPLETED') {
        await admin.from('orders').update({ status: 'PAID' }).eq('id', payment.order_id)
        await admin.from('order_status_history').insert({
          order_id: payment.order_id,
          from_status: payment.orders.status,
          to_status: 'PAID',
          actor_role: 'payment_webhook',
          reason: `Verified gateway payout ${payoutId}`,
        })
      }
      await recordAudit({ actorRole: 'payment_webhook', action: 'PAYMENT_VERIFIED_PAID', entityType: 'payments', entityId: payment.id, afterState: { payoutId, utr } })
    } else if (eventType === 'payout.failed' || eventType === 'payout.reversed') {
      await admin
        .from('payments')
        .update({ status: eventType === 'payout.reversed' ? 'REVERSED' : 'FAILED', failure_reason: payload?.reason || 'Gateway failure', webhook_verified_at: now })
        .eq('id', payment.id)
    }
    return ok(res, { received: true })
  }

  // 3. Auth session introspection
  if (pathname === '/api/auth/me' && method === 'GET') {
    const actor = await getActorFromRequest(req)
    if (!actor.configured) return fail(res, 'Supabase not configured.', 503)
    if (!actor.user) return ok(res, { authenticated: false, user: null, profile: null, roles: [], permissions: [] })
    return ok(res, {
      authenticated: true,
      user: { id: actor.user.id, email: actor.user.email, phone: actor.user.phone },
      profile: actor.profile,
      roles: actor.roles,
      permissions: actor.permissions,
      cityAssignments: actor.cityAssignments,
    })
  }

  const admin = getAdminClient()
  if (!admin) return fail(res, 'Database not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY.', 503)

  // 4. Public Catalogue: Brands, Models, Variants, Assessment Questions
  if (pathname === '/api/catalogue/brands' && method === 'GET') {
    const { data, error } = await admin
      .from('brands')
      .select('id, slug, name, logo_url, display_order')
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('display_order')
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [], 200, { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' })
  }

  if (pathname === '/api/catalogue/models' && method === 'GET') {
    let q = admin
      .from('device_models')
      .select('id, brand_id, slug, name, series, release_year, image_url, image_attribution, is_popular, brands!inner(id, slug, name, logo_url)')
      .eq('is_active', true)
      .is('deleted_at', null)
    const brandSlug = searchParams.get('brandSlug')
    const search = searchParams.get('search')?.trim()
    if (brandSlug) q = q.eq('brands.slug', brandSlug)
    if (search) q = q.ilike('name', `%${search}%`)
    const { data, error } = await q.order('is_popular', { ascending: false }).order('name')
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [], 200, { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' })
  }

  if (pathname === '/api/catalogue/variants' && method === 'GET') {
    const modelSlug = searchParams.get('modelSlug')
    const modelId = searchParams.get('modelId')
    let q = admin
      .from('device_variants')
      .select('id, model_id, sku, ram_gb, storage_gb, label, colours, base_price, min_price, device_models!inner(id, slug, name, brand_id)')
      .eq('is_active', true)
      .is('deleted_at', null)
    if (modelSlug) q = q.eq('device_models.slug', modelSlug)
    if (modelId) q = q.eq('model_id', modelId)
    const { data, error } = await q.order('storage_gb')
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [], 200, { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' })
  }

  if (pathname === '/api/assessment/questions' && method === 'GET') {
    const { data, error } = await admin
      .from('assessment_questions')
      .select('id, code, category, step_group, question_text, help_text, input_type, display_order, is_required, assessment_options(id, code, label, description, display_order, is_active)')
      .eq('is_active', true)
      .order('display_order')
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [], 200, { 'Cache-Control': 'public, s-maxage=300' })
  }

  // 5. Serviceable Locations (Database-driven: Kanyakumari, Tirunelveli, Thoothukudi, Tenkasi)
  if (pathname === '/api/locations/serviceable' && method === 'GET') {
    const pincode = searchParams.get('pincode')?.trim()
    if (pincode) {
      if (!/^[0-9]{6}$/.test(pincode)) return fail(res, 'Enter a valid 6-digit pincode.', 400)
      const { data, error } = await admin
        .from('pincodes')
        .select('id, code, area_name, is_serviceable, city_id, district_id, cities(id, name), districts(id, code, name)')
        .eq('code', pincode)
        .eq('is_serviceable', true)
        .maybeSingle()
      if (error) return fail(res, error.message, 500)
      return ok(res, { serviceable: Boolean(data), pincodeRecord: data })
    }

    const [{ data: districts }, { data: cities }, { data: pincodes }, { data: slots }] = await Promise.all([
      admin.from('districts').select('id, code, name, launch_order').eq('is_active', true).order('launch_order'),
      admin.from('cities').select('id, district_id, name').eq('is_active', true).order('name'),
      admin.from('pincodes').select('id, city_id, district_id, code, area_name').eq('is_serviceable', true).order('code'),
      admin.from('pickup_slots').select('id, city_id, label, start_time, end_time, max_bookings').eq('is_active', true).order('start_time'),
    ])
    return ok(res, { districts: districts || [], cities: cities || [], pincodes: pincodes || [], slots: slots || [] }, 200, {
      'Cache-Control': 'public, s-maxage=180',
    })
  }

  // 6. Server-Side Valuation & Quotation Snapshot
  if (pathname === '/api/quotations' && method === 'POST') {
    if (!checkRateLimit(`quote:${ip}`, { limit: 30, windowMs: 60_000 }).allowed) {
      return fail(res, 'Too many quotation requests. Please wait.', 429)
    }
    const body = await readJsonBody(req)
    const parsed = quotationRequestSchema.safeParse(body)
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { modelId, variantId, answers } = parsed.data
    const [{ data: variant }, { data: activeVersion }, { data: questions }] = await Promise.all([
      admin.from('device_variants').select('id, model_id, label, base_price, min_price, device_models!inner(id, brand_id, name)').eq('id', variantId).eq('model_id', modelId).single(),
      admin.from('pricing_versions').select('id, version_number, name').eq('status', 'active').single(),
      admin.from('assessment_questions').select('id, code, category, question_text, assessment_options(id, code, label, deduction_type, deduction_value)').eq('is_active', true),
    ])
    if (!variant) return fail(res, 'Selected smartphone variant unavailable.', 404)
    if (!activeVersion) return fail(res, 'No active pricing version configured.', 503)

    const { data: rules } = await admin.from('pricing_rules').select('*').eq('pricing_version_id', activeVersion.id).eq('is_active', true)
    const valuation = calculateServerValuation({
      variant: { id: variant.id, model_id: variant.model_id, brand_id: variant.device_models.brand_id, base_price: variant.base_price, min_price: variant.min_price },
      questions: questions || [],
      pricingRules: rules || [],
      answers,
    })

    const actor = await getActorFromRequest(req)
    const { data: quotation, error } = await admin
      .from('quotations')
      .insert({
        quote_reference: generateQuoteReference(),
        customer_id: actor.user?.id ?? null,
        pricing_version_id: activeVersion.id,
        model_id: modelId,
        variant_id: variantId,
        quote_type: 'ESTIMATE',
        base_price: valuation.base_price,
        total_deductions: valuation.total_deductions,
        total_additions: valuation.total_additions,
        final_amount: valuation.final_amount,
        answers_snapshot: answers,
        created_by: actor.user?.id ?? null,
      })
      .select('*')
      .single()

    if (error) return fail(res, error.message, 500)
    if (valuation.items.length > 0) {
      await admin.from('quotation_items').insert(valuation.items.map((item) => ({ quotation_id: quotation.id, ...item })))
    }
    return ok(res, { quotation, breakdown: valuation, pricingVersion: activeVersion }, 201)
  }

  // 7. OTP Send & Verify (Never simulate SMS OTP success when no SMS provider is configured)
  if (pathname === '/api/auth/otp/send' && method === 'POST') {
    if (!checkRateLimit(`otp:${ip}`, { limit: 10, windowMs: 600_000 }).allowed) {
      return fail(res, 'Too many OTP requests.', 429)
    }
    if (!process.env.SMS_PROVIDER_API_KEY) {
      return fail(res, 'SMS OTP provider is not configured. Use email authentication or configure an SMS provider.', 503)
    }
    const body = await readJsonBody(req)
    const parsed = indianPhoneSchema.safeParse(body?.phone)
    if (!parsed.success) return fail(res, 'Valid 10-digit Indian mobile number required.', 400)
    return fail(res, 'SMS dispatch integration is not yet enabled.', 501)
  }

  if (pathname === '/api/auth/otp/verify' && method === 'POST') {
    const body = await readJsonBody(req)
    const parsed = indianPhoneSchema.safeParse(body?.phone)
    if (!parsed.success || !/^\d{6}$/.test(String(body?.code || ''))) {
      return fail(res, 'Valid phone and 6-digit code required.', 400)
    }
    const phone = parsed.data.replace(/^\+91/, '')
    const { data: latest } = await admin
      .from('otp_verifications')
      .select('*')
      .eq('phone', phone)
      .is('verified_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!latest || new Date(latest.expires_at).getTime() < Date.now()) return fail(res, 'OTP expired or not found.', 400)
    if (latest.attempts >= latest.max_attempts) return fail(res, 'Maximum OTP attempts exceeded.', 429)
    if (!verifyOtpHash(phone, String(body.code), latest.code_hash)) {
      await admin.from('otp_verifications').update({ attempts: latest.attempts + 1 }).eq('id', latest.id)
      return fail(res, 'Incorrect OTP.', 400)
    }
    await admin.from('otp_verifications').update({ verified_at: new Date().toISOString() }).eq('id', latest.id)
    return ok(res, { verified: true })
  }

  // 8. Bookings (Idempotent, server-validated serviceability & quotation)
  if (pathname === '/api/bookings' && method === 'GET') {
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    const { data, error } = await admin
      .from('orders')
      .select('*, device_models(name, slug, image_url, brands(name)), device_variants(label), districts(name), cities(name)')
      .eq('customer_id', actor.user.id)
      .order('created_at', { ascending: false })
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [])
  }

  if (pathname === '/api/bookings' && method === 'POST') {
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required to create booking.', 401)
    const body = await readJsonBody(req)
    const parsed = bookingRequestSchema.safeParse(body)
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const input = parsed.data
    const idempotencyKey = req.headers['x-idempotency-key'] || input.idempotencyKey || `booking:${actor.user.id}:${input.quotationId}`

    const { data: existing } = await admin.from('orders').select('*').eq('idempotency_key', idempotencyKey).maybeSingle()
    if (existing) {
      if (existing.customer_id !== actor.user.id) return fail(res, 'Idempotency key conflict.', 409)
      return ok(res, { order: existing, duplicatePrevented: true })
    }

    const { data: quote } = await admin.from('quotations').select('*').eq('id', input.quotationId).single()
    if (!quote || new Date(quote.expires_at).getTime() < Date.now()) return fail(res, 'Quotation expired or missing.', 400)
    if (quote.customer_id && quote.customer_id !== actor.user.id) return fail(res, 'Quotation belongs to another user.', 403)

    const { data: pinRec } = await admin
      .from('pincodes')
      .select('id, code')
      .eq('code', input.pincode)
      .eq('city_id', input.cityId)
      .eq('district_id', input.districtId)
      .eq('is_serviceable', true)
      .maybeSingle()
    if (!pinRec) return fail(res, 'Selected pincode and city are not serviceable.', 400)

    const { data: slotRec } = await admin.from('pickup_slots').select('id, label, max_bookings').eq('id', input.pickupSlotId).eq('is_active', true).single()
    if (!slotRec) return fail(res, 'Pickup slot unavailable.', 400)

    const { data: order, error } = await admin
      .from('orders')
      .insert({
        order_reference: generateOrderReference(),
        customer_id: actor.user.id,
        model_id: quote.model_id,
        variant_id: quote.variant_id,
        initial_quotation_id: quote.id,
        status: 'REQUESTED',
        estimated_price: quote.final_amount,
        customer_name: input.customerName,
        customer_phone: input.customerPhone,
        customer_email: input.customerEmail || actor.user.email,
        district_id: input.districtId,
        city_id: input.cityId,
        pincode_id: pinRec.id,
        address_snapshot: { line1: input.addressLine1, line2: input.addressLine2 || '', landmark: input.landmark || '', pincode: pinRec.code },
        pickup_date: input.pickupDate,
        pickup_slot_id: slotRec.id,
        pickup_slot_label: slotRec.label,
        idempotency_key: idempotencyKey,
      })
      .select('*')
      .single()

    if (error) return fail(res, error.message, 500)

    await admin.from('order_status_history').insert({
      order_id: order.id,
      from_status: null,
      to_status: 'REQUESTED',
      actor_id: actor.user.id,
      actor_role: 'customer',
      reason: 'Customer booked doorstep pickup',
    })

    await Promise.all([
      recordAudit({ actorId: actor.user.id, actorRole: 'customer', action: 'ORDER_CREATED', entityType: 'orders', entityId: order.id, afterState: { ref: order.order_reference }, ipAddress: ip }),
      enqueueNotification({ userId: actor.user.id, title: `Pickup Requested (${order.order_reference})`, body: `Pickup requested for ${order.pickup_date} (${order.pickup_slot_label}).` }),
    ])

    return ok(res, { order }, 201)
  }

  // 9. Order Tracking (Reference + Phone Last 4)
  if (pathname === '/api/orders/track' && method === 'GET') {
    if (!checkRateLimit(`track:${ip}`, { limit: 20, windowMs: 60_000 }).allowed) {
      return fail(res, 'Too many tracking requests. Please wait.', 429)
    }
    const ref = searchParams.get('reference')?.trim().toUpperCase()
    const phoneLast4 = searchParams.get('phoneLast4')?.trim()
    if (!ref || !phoneLast4 || !/^\d{4}$/.test(phoneLast4)) {
      return fail(res, 'Provide order reference and last 4 digits of mobile.', 400)
    }
    const { data: order } = await admin
      .from('orders')
      .select('order_reference, status, estimated_price, final_offer_price, customer_phone, pickup_date, pickup_slot_label, created_at, device_models(name, image_url, brands(name)), device_variants(label), districts(name), cities(name), order_status_history(to_status, reason, created_at)')
      .eq('order_reference', ref)
      .maybeSingle()

    if (!order || !String(order.customer_phone || '').replace(/\D/g, '').endsWith(phoneLast4)) {
      return fail(res, 'Order not found.', 404)
    }
    return ok(res, {
      order_reference: order.order_reference,
      status: order.status,
      estimated_price: order.estimated_price,
      final_offer_price: order.final_offer_price,
      pickup_date: order.pickup_date,
      pickup_slot_label: order.pickup_slot_label,
      device: { brand: order.device_models?.brands?.name, model: order.device_models?.name, variant: order.device_variants?.label },
      location: { district: order.districts?.name, city: order.cities?.name },
      timeline: (order.order_status_history || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
    })
  }

  // 10. Offer Accept / Reject
  const offerMatch = pathname.match(/^\/api\/orders\/([^/]+)\/offer-response$/)
  if (offerMatch && method === 'POST') {
    const orderId = offerMatch[1]
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    const body = await readJsonBody(req)
    const parsed = offerResponseSchema.safeParse(body)
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { data: order } = await admin.from('orders').select('*').eq('id', orderId).eq('customer_id', actor.user.id).single()
    if (!order) return fail(res, 'Order not found.', 404)

    const target = parsed.data.decision === 'ACCEPT' ? 'OFFER_ACCEPTED' : 'OFFER_REJECTED'
    const reason = parsed.data.reason || (parsed.data.decision === 'ACCEPT' ? 'Customer accepted offer' : 'Customer rejected offer')
    const check = validateTransition({ fromStatus: order.status, toStatus: target, isCustomerOwner: true, reason })
    if (!check.valid) return fail(res, check.error, 409)

    const nextStatus = parsed.data.decision === 'ACCEPT' ? 'PAYMENT_PENDING' : 'OFFER_REJECTED'
    const { data: updated, error } = await admin.from('orders').update({ status: nextStatus, offer_responded_at: new Date().toISOString() }).eq('id', order.id).select('*').single()
    if (error) return fail(res, error.message, 500)

    await admin.from('order_status_history').insert({ order_id: order.id, from_status: order.status, to_status: nextStatus, actor_id: actor.user.id, actor_role: 'customer', reason })
    return ok(res, { order: updated })
  }

  // 11. Authenticated Order Details (Strict IDOR & City-Scope Enforcement)
  const orderDetailMatch = pathname.match(/^\/api\/orders\/([^/]+)$/)
  if (orderDetailMatch && method === 'GET') {
    const orderId = orderDetailMatch[1]
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    const { data: order } = await admin
      .from('orders')
      .select('*, device_models(name, brands(name)), device_variants(label), districts(name), cities(name), pincodes(code), order_assessments(id, source, answer_value, assessment_questions(question_text), assessment_options(label)), order_status_history(id, from_status, to_status, actor_role, reason, created_at), pickup_assignments(agent_id), inspections(*), payments(*)')
      .eq('id', orderId)
      .maybeSingle()
    if (!order) return fail(res, 'Order not found.', 404)

    const isOwner = order.customer_id === actor.user.id
    const isAuthorizedStaff =
      actor.profile?.user_type === 'employee' &&
      actor.profile?.is_active &&
      hasPermissionInSet(actor.roles, actor.permissions, 'orders.view') &&
      canAccessLocationScope({
        roles: actor.roles,
        cityAssignments: actor.cityAssignments,
        districtId: order.district_id,
        cityId: order.city_id,
      })
    const isAssignedAgent = order.pickup_assignments?.agent_id === actor.user.id
    const isAssignedInspector = order.inspections?.inspector_id === actor.user.id

    if (!isOwner && !isAuthorizedStaff && !isAssignedAgent && !isAssignedInspector) {
      return fail(res, 'Forbidden: You do not have access to this order.', 403)
    }

    return ok(res, {
      ...order,
      imei_masked: formatMaskedImeiFromLast4(order.imei_last4),
      internal_notes: isOwner ? undefined : order.internal_notes,
    })
  }

  return false
}
