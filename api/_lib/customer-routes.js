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
  applyRateLimit,
  getIstTodayString,
  logServerEvent,
} from './server.js'
import { calculateServerValuation, generateQuoteReference, generateOrderReference } from '../../src/lib/pricing.js'
import {
  CUSTOMER_RESCHEDULABLE_STATUSES,
  validateTransition,
} from '../../src/lib/order-state-machine.js'
import {
  ROLE_CODES,
  canAccessLocationScope,
  hasPermissionInSet,
} from '../../src/lib/rbac.js'
import {
  formatMaskedImeiFromLast4,
  getClientIpFromHeaders,
  isValidUuid,
  sanitizeOrderReference,
  sanitizePostgrestSearch,
  verifyOtpHash,
  verifyTurnstileToken,
  verifyWebhookSignature,
} from '../../src/lib/security.js'
import {
  addressSchema,
  bookingRequestSchema,
  customerCancelSchema,
  customerRescheduleSchema,
  indianPhoneSchema,
  offerResponseSchema,
  profileUpdateSchema,
  quotationRequestSchema,
  supportMessageSchema,
  supportTicketCreateSchema,
} from '../../src/lib/validation.js'
import { z } from 'zod'

const bookingSyncSchema = z.object({
  clientBookingRef: z.string().trim().min(4).max(128),
  modelSlug: z.string().trim().min(1).max(120),
  modelName: z.string().trim().max(160).optional().default(''),
  variantLabel: z.string().trim().max(120).optional().default(''),
  answers: z.record(z.string(), z.any()).optional().default({}),
  turnstileToken: z.string().trim().max(2048).optional(),
  contact: z.object({
    name: z.string().trim().min(2).max(120),
    mobile: indianPhoneSchema,
    email: z.string().trim().email().optional().or(z.literal('')).default(''),
    district: z.string().trim().min(2).max(100),
    city: z.string().trim().min(2).max(100),
    pin: z.string().trim().regex(/^[0-9]{6}$/, 'Enter a valid 6-digit Indian pincode.'),
    landmark: z.string().trim().max(160).optional().default(''),
    address: z.string().trim().min(4).max(400),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().trim().min(3).max(80),
    pickupSlotId: z.string().uuid().optional(),
  }),
})

export function mapLegacyAnswersToDbCodes(raw = {}) {
  const mapped = { ...raw }
  if (raw.display === 'Yes' || raw.spots || raw.lines || raw.discoloration) {
    mapped.display_condition = 'spots_or_lines'
  } else if (raw.glass === 'Yes') {
    mapped.display_condition = 'cracked_glass'
  } else if (!mapped.display_condition) {
    mapped.display_condition = 'flawless'
  }
  if (!mapped.touchscreen_working) mapped.touchscreen_working = raw.touch === 'No' ? 'no' : 'yes'
  if (!mapped.body_condition) {
    mapped.body_condition = raw.panel === 'Yes' ? 'bent_frame' : raw.body === 'Yes' ? 'dents_or_cracked_back' : 'flawless'
  }
  if (!mapped.battery_health) mapped.battery_health = raw.battery === 'Yes' ? 'below_75' : 'above_85'
  if (!mapped.camera_working) {
    mapped.camera_working = raw.front === 'Yes' || raw.rear === 'Yes' ? 'faulty' : raw.cameraGlass === 'Yes' ? 'glass_cracked' : 'yes'
  }
  if (!mapped.audio_working) mapped.audio_working = raw.speaker === 'Yes' || raw.mic === 'Yes' || raw.receiver === 'Yes' ? 'faulty' : 'yes'
  if (!mapped.charging_port) mapped.charging_port = raw.port === 'Yes' ? 'loose_or_faulty' : 'yes'
  if (!mapped.buttons_working) mapped.buttons_working = raw.volume === 'Yes' || raw.power === 'Yes' || raw.silent === 'Yes' ? 'faulty' : 'yes'
  if (!mapped.connectivity_working) mapped.connectivity_working = raw.calls === 'No' || raw.wifi === 'Yes' || raw.bluetooth === 'Yes' ? 'faulty' : 'yes'
  if (!mapped.biometrics_working) mapped.biometrics_working = raw.fingerprint === 'Yes' || raw.face === 'Yes' ? 'faulty' : 'yes'
  if (!mapped.repair_history) mapped.repair_history = raw.original === 'No' ? 'third_party' : 'never'
  if (!mapped.water_damage) mapped.water_damage = 'no'
  if (!mapped.accessories) {
    if (raw.charger === 'Yes' && raw.box === 'Yes') mapped.accessories = 'box_and_charger'
    else if (raw.charger === 'Yes') mapped.accessories = 'charger_only'
    else if (raw.box === 'Yes') mapped.accessories = 'box_only'
    else mapped.accessories = 'none'
  }
  return mapped
}

function findVariantMatch(variants, variantLabel = '') {
  if (!variants || variants.length === 0) return null
  const label = String(variantLabel || '').toLowerCase()
  const storageMatch = label.match(/(\d+)\s*(tb|gb)/g)
  if (!storageMatch) return variants[0]

  const parseGb = (tok) => {
    const num = Number.parseInt(tok, 10)
    return /tb/i.test(tok) ? num * 1024 : num
  }

  if (storageMatch.length >= 2) {
    const ram = parseGb(storageMatch[0])
    const storage = parseGb(storageMatch[storageMatch.length - 1])
    const exact = variants.find((v) => v.ram_gb === ram && v.storage_gb === storage)
    if (exact) return exact
  }
  const storage = parseGb(storageMatch[storageMatch.length - 1])
  return variants.find((v) => v.storage_gb === storage) || variants[0]
}

function deduplicateSlots(slots = []) {
  const unique = []
  const seen = new Set()
  for (const s of slots) {
    const k = `${s.city_id || 'global'}:${String(s.label || '').trim().toLowerCase()}`
    if (!seen.has(k)) {
      seen.add(k)
      unique.push(s)
    }
  }
  return unique
}

function validatePickupDateRange(dateStr) {
  const today = getIstTodayString()
  if (dateStr < today) {
    return { valid: false, error: 'Pickup date must be today or a future date.' }
  }
  const maxDate = new Date(`${today}T00:00:00Z`)
  maxDate.setUTCDate(maxDate.getUTCDate() + 30)
  const maxStr = maxDate.toISOString().slice(0, 10)
  if (dateStr > maxStr) {
    return { valid: false, error: 'Pickup date must be within the next 30 days.' }
  }
  return { valid: true }
}

async function checkSlotAvailability(admin, { slotId, cityId, pickupDate }) {
  const { data: slotRec } = await admin
    .from('pickup_slots')
    .select('id, city_id, label, max_bookings, is_active')
    .eq('id', slotId)
    .eq('is_active', true)
    .maybeSingle()

  if (!slotRec) {
    return { available: false, error: 'Selected pickup slot is unavailable.' }
  }
  if (slotRec.city_id && cityId && slotRec.city_id !== cityId) {
    return { available: false, error: 'Selected pickup slot is not available for this city.' }
  }

  const { count } = await admin
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('pickup_date', pickupDate)
    .eq('pickup_slot_id', slotRec.id)
    .not('status', 'in', '("CANCELLED","OFFER_REJECTED")')

  const booked = count || 0
  if (booked >= slotRec.max_bookings) {
    return {
      available: false,
      error: `The "${slotRec.label}" slot is fully booked on ${pickupDate}. Please choose another slot or date.`,
    }
  }
  return { available: true, slot: slotRec, remaining: slotRec.max_bookings - booked }
}

function sanitizeOrderForCustomer(order) {
  const insp = Array.isArray(order.inspections) ? order.inspections[0] : order.inspections
  const pickup = Array.isArray(order.pickup_assignments) ? order.pickup_assignments[0] : order.pickup_assignments
  return {
    id: order.id,
    order_reference: order.order_reference,
    status: order.status,
    estimated_price: order.estimated_price,
    actual_purchase_price: order.actual_purchase_price ?? order.final_offer_price,
    final_offer_price: order.final_offer_price,
    customer_offer_response: order.customer_offer_response,
    offer_responded_at: order.offer_responded_at,
    offer_rejection_reason: order.offer_rejection_reason,
    cancellation_reason: order.cancellation_reason,
    brand_name_snapshot: order.brand_name_snapshot,
    model_name_snapshot: order.model_name_snapshot,
    variant_label_snapshot: order.variant_label_snapshot,
    district_name_snapshot: order.district_name_snapshot,
    city_name_snapshot: order.city_name_snapshot,
    pincode_snapshot: order.pincode_snapshot,
    customer_name: order.customer_name,
    customer_phone: order.customer_phone,
    customer_email: order.customer_email,
    address_snapshot: order.address_snapshot,
    district_id: order.district_id,
    city_id: order.city_id,
    pincode_id: order.pincode_id,
    pickup_date: order.pickup_date,
    pickup_slot_id: order.pickup_slot_id,
    pickup_slot_label: order.pickup_slot_label,
    created_at: order.created_at,
    updated_at: order.updated_at,
    device_models: order.device_models,
    device_variants: order.device_variants,
    districts: order.districts,
    cities: order.cities,
    pincodes: order.pincodes,
    // Customer-safe inspection summary ONLY (never internal_remarks, imei_hash, or private photos)
    inspection_summary: insp
      ? {
          status: insp.status,
          display_condition: insp.display_condition,
          body_condition: insp.body_condition,
          battery_health_pct: insp.battery_health_pct,
          imei_verified: Boolean(insp.imei_verified),
          water_damage_detected: Boolean(insp.water_damage_detected),
          submitted_at: insp.submitted_at,
        }
      : null,
    // Customer-safe pickup summary ONLY (no internal staff phone numbers)
    pickup_summary: pickup
      ? {
          status: pickup.status,
          scheduled_date: pickup.scheduled_date,
          slot_label: pickup.slot_label,
          rescheduled_count: pickup.rescheduled_count || 0,
          picked_up_at: pickup.picked_up_at,
          failure_reason: pickup.status === 'FAILED' ? pickup.failure_reason : null,
        }
      : null,
    offers: (order.offers || [])
      .map((o) => ({
        id: o.id,
        revision_number: o.revision_number,
        estimated_price_snapshot: o.estimated_price_snapshot,
        offered_price: o.offered_price,
        currency: o.currency,
        status: o.status,
        notes: o.notes,
        response_reason: o.response_reason,
        responded_at: o.responded_at,
        created_at: o.created_at,
      }))
      .sort((a, b) => b.revision_number - a.revision_number),
    payments: (order.payments || [])
      .map((p) => ({
        id: p.id,
        amount: p.amount,
        currency: p.currency,
        method: p.method,
        status: p.status,
        reference: p.gateway_reference || p.gateway_payout_id || null,
        is_manual: p.gateway_provider === 'manual_admin_record',
        payment_date: p.payment_date,
        paid_at: p.paid_at,
        created_at: p.created_at,
      }))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
    order_status_history: (order.order_status_history || [])
      .map((h) => ({
        id: h.id,
        from_status: h.from_status,
        to_status: h.to_status,
        reason: h.reason,
        created_at: h.created_at,
      }))
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
  }
}

function generateTicketNumber() {
  const now = new Date()
  const y = String(now.getUTCFullYear()).slice(-2)
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase()
  return `SRT-${y}${m}${d}-${rand}`
}

export async function handlePublicAndCustomerRoutes(req, res, pathname, searchParams) {
  const method = req.method
  const ip = getClientIpFromHeaders(req.headers)

  // 1. Live Database Health Check (HTTP 200 when operational, HTTP 503 when unavailable)
  if (pathname === '/api/health' && method === 'GET') {
    if (!isServerSupabaseConfigured()) {
      return fail(res, 'Database is not configured.', 503, {
        service: 'SOREĽ Platform API',
        status: 'unavailable',
        database: 'not_configured',
        timestamp: new Date().toISOString(),
      })
    }
    try {
      const admin = getAdminClient()
      const { error } = await admin.from('states').select('id').limit(1).abortSignal(AbortSignal.timeout(3000))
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
        .update({
          status: 'PAID',
          gateway_reference: utr || payment.gateway_reference,
          webhook_verified_at: now,
          paid_at: now,
        })
        .eq('id', payment.id)

      if (payment.orders && !['PURCHASE_COMPLETED', 'PAYMENT_COMPLETED'].includes(payment.orders.status)) {
        await admin.from('orders').update({ status: 'PAYMENT_COMPLETED' }).eq('id', payment.order_id)
        await admin.from('order_status_history').insert({
          order_id: payment.order_id,
          from_status: payment.orders.status,
          to_status: 'PAYMENT_COMPLETED',
          actor_role: 'payment_webhook',
          reason: `Verified gateway payout ${payoutId}`,
        })
      }
      await recordAudit({
        actorRole: 'payment_webhook',
        action: 'PAYMENT_WEBHOOK_VERIFIED',
        entityType: 'payments',
        entityId: payment.id,
        afterState: { payoutId, utr },
      })
    } else if (eventType === 'payout.failed' || eventType === 'payout.reversed') {
      await admin
        .from('payments')
        .update({
          status: eventType === 'payout.reversed' ? 'REVERSED' : 'FAILED',
          failure_reason: payload?.reason || 'Gateway failure',
          webhook_verified_at: now,
        })
        .eq('id', payment.id)
    }
    return ok(res, { received: true })
  }

  // 3. Auth session introspection (never cached)
  if (pathname === '/api/auth/me' && method === 'GET') {
    const actor = await getActorFromRequest(req)
    if (!actor.configured) return fail(res, 'Supabase not configured.', 503)
    if (!actor.user) {
      return ok(res, {
        authenticated: false,
        isAdmin: false,
        isEmployee: false,
        user: null,
        profile: null,
        roles: [],
        permissions: [],
      })
    }
    const isEmployee = Boolean(actor.profile?.is_active) && actor.profile?.user_type === 'employee'
    const isAdmin = isEmployee && actor.roles.includes(ROLE_CODES.SUPER_ADMIN)
    return ok(res, {
      authenticated: true,
      isAdmin,
      isEmployee,
      accountType: isAdmin ? 'ADMIN' : isEmployee ? 'EMPLOYEE' : 'CUSTOMER',
      user: { id: actor.user.id, email: actor.user.email, phone: actor.user.phone },
      profile: actor.profile,
      roles: actor.roles,
      permissions: actor.permissions,
      cityAssignments: actor.cityAssignments,
    })
  }

  const admin = getAdminClient()
  if (!admin) return fail(res, 'Database not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY.', 503)

  // 4. Combined Public Storefront Bootstrap (1 cached request instead of 4+)
  if (pathname === '/api/bootstrap' && method === 'GET') {
    const [
      { data: brands },
      { data: models },
      { data: variants },
      { data: districts },
      { data: cities },
      { data: pincodes },
      { data: slots },
      { data: faqs },
      { data: settings },
      { data: questions },
    ] = await Promise.all([
      admin.from('brands').select('id, slug, name, logo_url, display_order').eq('is_active', true).is('deleted_at', null).order('display_order').order('name'),
      admin.from('device_models').select('id, brand_id, slug, name, series, release_year, image_url, image_attribution, is_popular, brands!inner(id, slug, name, logo_url, is_active)').eq('is_active', true).eq('brands.is_active', true).is('deleted_at', null).order('is_popular', { ascending: false }).order('name'),
      admin.from('device_variants').select('id, model_id, sku, ram_gb, storage_gb, label, colours, base_price, min_price, device_models!inner(id, slug, name, brand_id, is_active)').eq('is_active', true).eq('device_models.is_active', true).is('deleted_at', null).order('storage_gb'),
      admin.from('districts').select('id, code, name, launch_order').eq('is_active', true).order('launch_order'),
      admin.from('cities').select('id, district_id, name').eq('is_active', true).order('name'),
      admin.from('pincodes').select('id, city_id, district_id, code, area_name, districts!inner(is_active), cities!inner(is_active)').eq('is_serviceable', true).eq('districts.is_active', true).eq('cities.is_active', true).order('code'),
      admin.from('pickup_slots').select('id, city_id, label, start_time, end_time, max_bookings').eq('is_active', true).order('start_time'),
      admin.from('faqs').select('id, category, question, answer, display_order').eq('is_active', true).order('display_order'),
      admin.from('admin_settings').select('key, value').eq('is_public', true),
      admin.from('assessment_questions').select('id, code, category, step_group, question_text, help_text, input_type, display_order, is_required, assessment_options(id, code, label, description, deduction_type, deduction_value, display_order, is_active)').eq('is_active', true).order('display_order'),
    ])

    const seenQ = new Set()
    const uniqueFaqs = (faqs || []).filter((f) => {
      const k = String(f.question || '').toLowerCase()
      if (seenQ.has(k)) return false
      seenQ.add(k)
      return true
    })

    const activeQuestions = (questions || []).map((q) => ({
      ...q,
      assessment_options: (q.assessment_options || [])
        .filter((o) => o.is_active !== false)
        .sort((a, b) => (a.display_order ?? 100) - (b.display_order ?? 100)),
    }))

    return ok(
      res,
      {
        brands: brands || [],
        models: models || [],
        variants: variants || [],
        questions: activeQuestions,
        locations: {
          districts: districts || [],
          cities: cities || [],
          pincodes: pincodes || [],
          slots: deduplicateSlots(slots || []),
        },
        faqs: uniqueFaqs,
        settings: Object.fromEntries((settings || []).map((s) => [s.key, s.value])),
      },
      200,
      { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' }
    )
  }

  // 5. Public Catalogue (cached)
  if (pathname === '/api/catalogue/brands' && method === 'GET') {
    const { data, error } = await admin
      .from('brands')
      .select('id, slug, name, logo_url, display_order')
      .eq('is_active', true)
      .is('deleted_at', null)
      .order('display_order')
      .order('name')
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [], 200, { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' })
  }

  if (pathname === '/api/catalogue/models' && method === 'GET') {
    let q = admin
      .from('device_models')
      .select('id, brand_id, slug, name, series, release_year, image_url, image_attribution, is_popular, brands!inner(id, slug, name, logo_url, is_active)')
      .eq('is_active', true)
      .eq('brands.is_active', true)
      .is('deleted_at', null)
    const brandSlug = searchParams.get('brandSlug')?.trim()
    const search = sanitizePostgrestSearch(searchParams.get('search'))
    if (brandSlug) q = q.eq('brands.slug', brandSlug)
    if (search) q = q.ilike('name', `%${search}%`)
    const { data, error } = await q.order('is_popular', { ascending: false }).order('name')
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [], 200, { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' })
  }

  if (pathname === '/api/catalogue/variants' && method === 'GET') {
    const modelSlug = searchParams.get('modelSlug')?.trim()
    const modelId = searchParams.get('modelId')?.trim()
    let q = admin
      .from('device_variants')
      .select('id, model_id, sku, ram_gb, storage_gb, label, colours, base_price, min_price, device_models!inner(id, slug, name, brand_id, is_active)')
      .eq('is_active', true)
      .eq('device_models.is_active', true)
      .is('deleted_at', null)
    if (modelSlug) q = q.eq('device_models.slug', modelSlug)
    if (modelId && isValidUuid(modelId)) q = q.eq('model_id', modelId)
    const { data, error } = await q.order('storage_gb')
    if (error) return fail(res, error.message, 500)
    return ok(res, data || [], 200, { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=180' })
  }

  if (pathname === '/api/assessment/questions' && method === 'GET') {
    const { data, error } = await admin
      .from('assessment_questions')
      .select('id, code, category, step_group, question_text, help_text, input_type, display_order, is_required, assessment_options(id, code, label, description, deduction_type, deduction_value, display_order, is_active)')
      .eq('is_active', true)
      .order('display_order')
    if (error) return fail(res, error.message, 500)
    const filtered = (data || []).map((q) => ({
      ...q,
      assessment_options: (q.assessment_options || [])
        .filter((o) => o.is_active !== false)
        .sort((a, b) => (a.display_order ?? 100) - (b.display_order ?? 100)),
    }))
    return ok(res, filtered, 200, { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' })
  }

  // 6. Public CMS content (FAQs & active banners — deduplicated)
  if (pathname === '/api/public/content' && method === 'GET') {
    const [{ data: banners, error: bannerError }, { data: faqs }, { data: settings }] = await Promise.all([
      admin.from('banners').select('*').eq('is_active', true).order('display_order').order('id'),
      admin.from('faqs').select('*').eq('is_active', true).order('display_order'),
      admin.from('admin_settings').select('key, value').eq('is_public', true),
    ])
    if (bannerError) return fail(res, 'Could not load website banners.', 500)
    const uniqueFaqs = []
    const seenQ = new Set()
    for (const f of faqs || []) {
      const k = String(f.question || '').toLowerCase()
      if (!seenQ.has(k)) {
        seenQ.add(k)
        uniqueFaqs.push(f)
      }
    }
    return ok(
      res,
      {
        banners: banners || [],
        faqs: uniqueFaqs,
        settings: Object.fromEntries((settings || []).map((s) => [s.key, s.value])),
      },
      200,
      { 'Cache-Control': 'no-store' }
    )
  }

  // 7. Serviceable Locations & Live Slot Capacity
  if (pathname === '/api/locations/serviceable' && method === 'GET') {
    const pincode = searchParams.get('pincode')?.trim()
    if (pincode) {
      if (!/^[0-9]{6}$/.test(pincode)) return fail(res, 'Enter a valid 6-digit pincode.', 400)
      const { data, error } = await admin
        .from('pincodes')
        .select('id, code, area_name, is_serviceable, city_id, district_id, cities!inner(id, name, is_active), districts!inner(id, code, name, is_active)')
        .eq('code', pincode)
        .eq('is_serviceable', true)
        .eq('cities.is_active', true)
        .eq('districts.is_active', true)
        .maybeSingle()
      if (error) return fail(res, error.message, 500)
      return ok(
        res,
        { serviceable: Boolean(data), pincodeRecord: data },
        200,
        { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' }
      )
    }

    const requestedDate = searchParams.get('date')?.trim()
    const requestedCityId = searchParams.get('cityId')?.trim()

    const [{ data: districts }, { data: cities }, { data: pincodes }, { data: slots }] = await Promise.all([
      admin.from('districts').select('id, code, name, launch_order').eq('is_active', true).order('launch_order'),
      admin.from('cities').select('id, district_id, name').eq('is_active', true).order('name'),
      admin.from('pincodes').select('id, city_id, district_id, code, area_name, districts!inner(is_active), cities!inner(is_active)').eq('is_serviceable', true).eq('districts.is_active', true).eq('cities.is_active', true).order('code'),
      admin.from('pickup_slots').select('id, city_id, label, start_time, end_time, max_bookings').eq('is_active', true).order('start_time'),
    ])

    let filteredSlots = deduplicateSlots(slots || [])
    if (requestedCityId && isValidUuid(requestedCityId)) {
      const citySpecific = filteredSlots.filter((s) => s.city_id === requestedCityId)
      const globalSlots = filteredSlots.filter((s) => !s.city_id)
      filteredSlots = citySpecific.length > 0 ? citySpecific : globalSlots
    }

    // If a specific pickup date is requested, compute live remaining capacity per slot
    if (requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
      const { data: dayOrders } = await admin
        .from('orders')
        .select('pickup_slot_id')
        .eq('pickup_date', requestedDate)
        .not('status', 'in', '("CANCELLED","OFFER_REJECTED")')

      const countBySlot = new Map()
      for (const o of dayOrders || []) {
        if (o.pickup_slot_id) countBySlot.set(o.pickup_slot_id, (countBySlot.get(o.pickup_slot_id) || 0) + 1)
      }
      filteredSlots = filteredSlots.map((s) => {
        const booked = countBySlot.get(s.id) || 0
        const remaining = Math.max(0, Number(s.max_bookings || 10) - booked)
        return { ...s, booked_count: booked, remaining, is_available: remaining > 0 }
      })
      return ok(
        res,
        { districts: districts || [], cities: cities || [], pincodes: pincodes || [], slots: filteredSlots },
        200,
        { 'Cache-Control': 'no-store' }
      )
    }

    return ok(
      res,
      { districts: districts || [], cities: cities || [], pincodes: pincodes || [], slots: filteredSlots },
      200,
      { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=180' }
    )
  }

  // 8. Server-Side Estimated Price Calculation & Quotation Snapshot
  if (pathname === '/api/quotations' && method === 'POST') {
    if (!(await applyRateLimit(res, admin, `quote:${ip}`, { limit: 30, windowMs: 60_000 }))) return true
    const body = await readJsonBody(req)
    if (!body) return fail(res, 'Invalid JSON body.', 400)
    const parsed = quotationRequestSchema.safeParse(body)
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { modelId, variantId, answers: rawAnswers } = parsed.data
    const answers = mapLegacyAnswersToDbCodes(rawAnswers)

    const [{ data: variant }, { data: activeVersion }, { data: questions }] = await Promise.all([
      admin
        .from('device_variants')
        .select('id, model_id, label, base_price, min_price, is_active, deleted_at, device_models!inner(id, brand_id, name, is_active, deleted_at, brands!inner(id, is_active, deleted_at))')
        .eq('id', variantId)
        .eq('model_id', modelId)
        .eq('is_active', true)
        .is('deleted_at', null)
        .eq('device_models.is_active', true)
        .is('device_models.deleted_at', null)
        .eq('device_models.brands.is_active', true)
        .is('device_models.brands.deleted_at', null)
        .maybeSingle(),
      admin.from('pricing_versions').select('id, version_number, name').eq('status', 'active').maybeSingle(),
      admin
        .from('assessment_questions')
        .select('id, code, category, question_text, assessment_options(id, code, label, deduction_type, deduction_value, is_active)')
        .eq('is_active', true),
    ])
    if (!variant) return fail(res, 'Selected smartphone model or variant is currently unavailable.', 404)
    if (!activeVersion) return fail(res, 'No active pricing version configured.', 503)

    const activeQuestions = (questions || []).map((q) => ({
      ...q,
      assessment_options: (q.assessment_options || []).filter((o) => o.is_active !== false),
    }))

    const { data: rules } = await admin
      .from('pricing_rules')
      .select('*')
      .eq('pricing_version_id', activeVersion.id)
      .eq('is_active', true)

    const valuation = calculateServerValuation({
      variant: {
        id: variant.id,
        model_id: variant.model_id,
        brand_id: variant.device_models.brand_id,
        base_price: variant.base_price,
        min_price: variant.min_price,
      },
      questions: activeQuestions,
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
      await admin
        .from('quotation_items')
        .insert(valuation.items.map((item) => ({ quotation_id: quotation.id, ...item })))
    }
    return ok(res, { quotation, breakdown: valuation, pricingVersion: activeVersion }, 201)
  }

  // 9. Customer Profile & Saved Addresses
  if (pathname === '/api/profile') {
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    if (method === 'GET') return ok(res, actor.profile)
    if (method === 'PATCH') {
      const parsed = profileUpdateSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const cleanPhone = parsed.data.phone ? parsed.data.phone.replace(/^\+91/, '').replace(/\D/g, '') : undefined
      const { data, error } = await admin
        .from('profiles')
        .update({
          full_name: parsed.data.full_name,
          ...(cleanPhone ? { phone: cleanPhone } : {}),
        })
        .eq('id', actor.user.id)
        .select('*')
        .single()
      if (error) return fail(res, error.code === '23505' ? 'That phone number is already associated with another account.' : error.message, error.code === '23505' ? 409 : 500)
      return ok(res, data)
    }
  }

  if (pathname === '/api/addresses') {
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    if (method === 'GET') {
      const { data, error } = await admin
        .from('addresses')
        .select('*, districts(name), cities(name), pincodes(code, area_name)')
        .eq('user_id', actor.user.id)
        .is('deleted_at', null)
        .order('is_default', { ascending: false })
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }
    if (method === 'POST') {
      const parsed = addressSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())
      const { data: pinCheck } = await admin
        .from('pincodes')
        .select('id')
        .eq('id', parsed.data.pincode_id)
        .eq('city_id', parsed.data.city_id)
        .eq('district_id', parsed.data.district_id)
        .eq('is_serviceable', true)
        .maybeSingle()
      if (!pinCheck) return fail(res, 'Selected pincode, city, and district are not serviceable.', 400)
      if (parsed.data.is_default) {
        await admin.from('addresses').update({ is_default: false }).eq('user_id', actor.user.id)
      }
      const { data, error } = await admin
        .from('addresses')
        .insert({ ...parsed.data, user_id: actor.user.id })
        .select('*, districts(name), cities(name), pincodes(code, area_name)')
        .single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data, 201)
    }
    if (method === 'DELETE') {
      const id = searchParams.get('id')
      if (!id || !isValidUuid(id)) return fail(res, 'Valid address id required.', 400)
      const { error } = await admin
        .from('addresses')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', actor.user.id)
      if (error) return fail(res, error.message, 500)
      return ok(res, { deleted: true })
    }
  }

  // 10. OTP Send & Verify (Never simulates OTP without a configured SMS provider)
  if (pathname === '/api/auth/otp/send' && method === 'POST') {
    if (!(await applyRateLimit(res, admin, `otp:${ip}`, { limit: 10, windowMs: 600_000 }))) return true
    if (!process.env.SMS_PROVIDER_API_KEY) {
      return fail(res, 'SMS OTP provider is not configured. Use email sign-in or email verification code.', 503)
    }
    return fail(res, 'SMS dispatch integration is not yet enabled.', 501)
  }

  if (pathname === '/api/auth/otp/verify' && method === 'POST') {
    if (!(await applyRateLimit(res, admin, `otp-verify:${ip}`, { limit: 15, windowMs: 600_000 }))) return true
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

  // 11. Authenticated Customer Bookings (GET / POST)
  if (pathname === '/api/bookings' && method === 'GET') {
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    const page = Math.max(1, Number(searchParams.get('page') || 1))
    const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit') || 20)))
    const offset = (page - 1) * limit

    const { data, count, error } = await admin
      .from('orders')
      .select(
        'id, order_reference, status, estimated_price, actual_purchase_price, final_offer_price, customer_offer_response, brand_name_snapshot, model_name_snapshot, variant_label_snapshot, district_name_snapshot, city_name_snapshot, pincode_snapshot, pickup_date, pickup_slot_label, created_at, device_models(name, slug, image_url, brands(name)), device_variants(label), districts(name), cities(name), pickup_assignments(status, scheduled_date, slot_label), inspections(status, submitted_at), offers(id, revision_number, offered_price, status, notes, created_at, responded_at), payments(id, amount, method, status, gateway_reference, gateway_provider, payment_date, paid_at)',
        { count: 'exact' }
      )
      .eq('customer_id', actor.user.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1)

    if (error) return fail(res, error.message, 500)
    const sanitized = (data || []).map((o) => ({
      ...o,
      payments: (o.payments || []).map((p) => ({
        ...p,
        is_manual: p.gateway_provider === 'manual_admin_record',
      })),
    }))
    return ok(res, { items: sanitized, pagination: { page, limit, total: count || 0 } })
  }

  if (pathname === '/api/bookings' && method === 'POST') {
    if (!(await applyRateLimit(res, admin, `booking:${ip}`, { limit: 15, windowMs: 60_000 }))) return true
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required. Please sign in to book a pickup.', 401)
    if (!(await applyRateLimit(res, admin, `booking-user:${actor.user.id}`, { limit: 10, windowMs: 60_000 }))) return true

    const body = await readJsonBody(req)
    if (!body) return fail(res, 'Invalid JSON body.', 400)

    const turnstile = await verifyTurnstileToken(
      body.turnstileToken || req.headers['x-turnstile-token'],
      ip
    )
    if (!turnstile.success) return fail(res, turnstile.error, 403)

    const parsed = bookingRequestSchema.safeParse(body)
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const input = parsed.data
    const dateCheck = validatePickupDateRange(input.pickupDate)
    if (!dateCheck.valid) return fail(res, dateCheck.error, 400)

    const idempotencyKey = String(
      req.headers['x-idempotency-key'] ||
      input.idempotencyKey ||
      `booking:${actor.user.id}:${input.quotationId}`
    ).slice(0, 128)

    const { data: existing } = await admin
      .from('orders')
      .select('*')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle()

    if (existing) {
      if (existing.customer_id !== actor.user.id) return fail(res, 'Idempotency key conflict.', 409)
      return ok(res, { order: sanitizeOrderForCustomer(existing), duplicatePrevented: true })
    }

    const { data: quote } = await admin
      .from('quotations')
      .select('*, device_models!inner(id, name, is_active, deleted_at, brands!inner(name, is_active, deleted_at)), device_variants!inner(id, label, is_active, deleted_at)')
      .eq('id', input.quotationId)
      .maybeSingle()

    if (!quote || new Date(quote.expires_at).getTime() < Date.now()) {
      return fail(res, 'Quotation expired or missing. Please recalculate your estimate.', 400)
    }
    if (quote.customer_id && quote.customer_id !== actor.user.id) {
      return fail(res, 'Quotation belongs to another customer.', 403)
    }
    if (
      !quote.device_models?.is_active || quote.device_models?.deleted_at ||
      !quote.device_models?.brands?.is_active || quote.device_models?.brands?.deleted_at ||
      !quote.device_variants?.is_active || quote.device_variants?.deleted_at
    ) {
      return fail(res, 'Selected smartphone model or variant is no longer active.', 400)
    }

    const { data: pinRec } = await admin
      .from('pincodes')
      .select('id, code, cities!inner(id, name, is_active), districts!inner(id, name, is_active)')
      .eq('code', input.pincode)
      .eq('city_id', input.cityId)
      .eq('district_id', input.districtId)
      .eq('is_serviceable', true)
      .eq('cities.is_active', true)
      .eq('districts.is_active', true)
      .maybeSingle()

    if (!pinRec) return fail(res, `Pincode ${input.pincode} in the selected city is not serviceable.`, 400)

    const slotCheck = await checkSlotAvailability(admin, {
      slotId: input.pickupSlotId,
      cityId: input.cityId,
      pickupDate: input.pickupDate,
    })
    if (!slotCheck.available) return fail(res, slotCheck.error, 409)

    const cleanPhone = input.customerPhone.replace(/^\+91/, '').replace(/\D/g, '')
    const orderReference = generateOrderReference()
    const addressSnapshot = {
      line1: input.addressLine1,
      line2: input.addressLine2 || '',
      landmark: input.landmark || '',
      pincode: pinRec.code,
    }

    // Attempt atomic transactional creation via PostgreSQL RPC (Migration 0008)
    let order
    let duplicatePrevented = false
    const rpcResult = await admin.rpc('create_booking_atomic', {
      p_order_reference: orderReference,
      p_customer_id: actor.user.id,
      p_model_id: quote.model_id,
      p_variant_id: quote.variant_id,
      p_quotation_id: quote.id,
      p_estimated_price: quote.final_amount,
      p_brand_name: quote.device_models?.brands?.name || '',
      p_model_name: quote.device_models?.name || '',
      p_variant_label: quote.device_variants?.label || '',
      p_district_id: input.districtId,
      p_district_name: pinRec.districts?.name || '',
      p_city_id: input.cityId,
      p_city_name: pinRec.cities?.name || '',
      p_pincode_id: pinRec.id,
      p_pincode: pinRec.code,
      p_answers_snapshot: quote.answers_snapshot || {},
      p_customer_name: input.customerName,
      p_customer_phone: cleanPhone,
      p_customer_email: input.customerEmail || actor.user.email || null,
      p_address_snapshot: addressSnapshot,
      p_pickup_date: input.pickupDate,
      p_pickup_slot_id: slotCheck.slot.id,
      p_pickup_slot_label: slotCheck.slot.label,
      p_idempotency_key: idempotencyKey,
      p_assessments: [],
    })

    if (!rpcResult.error && rpcResult.data) {
      const row = Array.isArray(rpcResult.data) ? rpcResult.data[0] : rpcResult.data
      duplicatePrevented = Boolean(row?.duplicate_prevented)
      const { data: fetched } = await admin.from('orders').select('*').eq('id', row.order_id).single()
      order = fetched
    } else if (rpcResult.error?.message?.includes('SLOT_FULL')) {
      return fail(res, `The "${slotCheck.slot.label}" slot is now full on ${input.pickupDate}. Please pick another slot.`, 409)
    } else if (rpcResult.error && !['PGRST202', '42883'].includes(rpcResult.error.code)) {
      return fail(res, rpcResult.error.message || 'Could not create booking.', 500)
    } else {
      // Fallback ONLY when Migration 0008 has not yet been applied
      logServerEvent('warn', 'booking_rpc_missing_fallback', { code: rpcResult.error?.code })
      const { data: inserted, error: insErr } = await admin
        .from('orders')
        .insert({
          order_reference: orderReference,
          customer_id: actor.user.id,
          model_id: quote.model_id,
          variant_id: quote.variant_id,
          initial_quotation_id: quote.id,
          status: 'NEW_BOOKING',
          estimated_price: quote.final_amount,
          customer_offer_response: 'PENDING',
          brand_name_snapshot: quote.device_models?.brands?.name || '',
          model_name_snapshot: quote.device_models?.name || '',
          variant_label_snapshot: quote.device_variants?.label || '',
          district_name_snapshot: pinRec.districts?.name || '',
          city_name_snapshot: pinRec.cities?.name || '',
          pincode_snapshot: pinRec.code,
          assessment_answers_snapshot: quote.answers_snapshot || {},
          customer_name: input.customerName,
          customer_phone: cleanPhone,
          customer_email: input.customerEmail || actor.user.email || null,
          district_id: input.districtId,
          city_id: input.cityId,
          pincode_id: pinRec.id,
          address_snapshot: addressSnapshot,
          pickup_date: input.pickupDate,
          pickup_slot_id: slotCheck.slot.id,
          pickup_slot_label: slotCheck.slot.label,
          idempotency_key: idempotencyKey,
        })
        .select('*')
        .single()

      if (insErr) {
        if (insErr.code === '23505') {
          const { data: raceOrder } = await admin.from('orders').select('*').eq('idempotency_key', idempotencyKey).maybeSingle()
          if (raceOrder && raceOrder.customer_id === actor.user.id) {
            return ok(res, { order: sanitizeOrderForCustomer(raceOrder), duplicatePrevented: true })
          }
        }
        return fail(res, insErr.message, 500)
      }
      order = inserted
      if (!quote.customer_id) {
        await admin.from('quotations').update({ customer_id: actor.user.id }).eq('id', quote.id)
      }
      await admin.from('order_status_history').insert({
        order_id: order.id,
        from_status: null,
        to_status: 'NEW_BOOKING',
        actor_id: actor.user.id,
        actor_role: 'customer',
        reason: 'Customer submitted phone-selling booking',
      })
    }

    if (!duplicatePrevented && order) {
      await Promise.all([
        recordAudit({
          actorId: actor.user.id,
          actorRole: 'customer',
          action: 'BOOKING_CREATED',
          entityType: 'orders',
          entityId: order.id,
          afterState: { order_reference: order.order_reference, estimated_price: order.estimated_price },
          ipAddress: ip,
        }),
        enqueueNotification({
          userId: actor.user.id,
          title: `Booking Confirmed (${order.order_reference})`,
          body: `Online estimate: INR ${order.estimated_price}. Final offer will be shared after physical inspection.`,
        }),
      ])
    }

    return ok(
      res,
      { order: sanitizeOrderForCustomer(order), duplicatePrevented },
      duplicatePrevented ? 200 : 201
    )
  }

  // 12. Authenticated Booking Sync (for slug-based drafts; NO anonymous profile creation!)
  if (pathname === '/api/bookings/sync' && method === 'POST') {
    if (!(await applyRateLimit(res, admin, `booking-sync:${ip}`, { limit: 20, windowMs: 60_000 }))) return true
    const actor = await getActorFromRequest(req)
    if (!actor.user) {
      return fail(res, 'Authentication required. Please sign in to confirm your pickup booking.', 401)
    }

    const body = await readJsonBody(req)
    if (!body) return fail(res, 'Invalid JSON body.', 400)

    const turnstile = await verifyTurnstileToken(
      body.turnstileToken || req.headers['x-turnstile-token'],
      ip
    )
    if (!turnstile.success) return fail(res, turnstile.error, 403)

    const parsed = bookingSyncSchema.safeParse(body)
    if (!parsed.success) return fail(res, 'Invalid booking details.', 400, parsed.error.flatten())

    const input = parsed.data
    const dateCheck = validatePickupDateRange(input.contact.date)
    if (!dateCheck.valid) return fail(res, dateCheck.error, 400)

    const idempotencyKey = `sync:${actor.user.id}:${input.clientBookingRef.toUpperCase()}`
    const { data: existingOrder } = await admin
      .from('orders')
      .select('*')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle()

    if (existingOrder) {
      return ok(res, { order: sanitizeOrderForCustomer(existingOrder), duplicatePrevented: true }, 200)
    }

    const { data: pinRec } = await admin
      .from('pincodes')
      .select('id, code, city_id, district_id, is_serviceable, cities!inner(id, name, is_active), districts!inner(id, name, is_active)')
      .eq('code', input.contact.pin)
      .eq('is_serviceable', true)
      .eq('cities.is_active', true)
      .eq('districts.is_active', true)
      .maybeSingle()

    if (!pinRec) {
      return fail(res, `Pincode ${input.contact.pin} is currently not serviceable.`, 400)
    }

    // Resolve and verify pickup slot + capacity
    let slotId = input.contact.pickupSlotId || null
    if (!slotId) {
      const { data: candidateSlots } = await admin
        .from('pickup_slots')
        .select('id, city_id, label, max_bookings')
        .eq('is_active', true)
      const matched = (candidateSlots || []).find(
        (s) =>
          (!s.city_id || s.city_id === pinRec.city_id) &&
          s.label.toLowerCase() === input.contact.time.toLowerCase()
      )
      slotId = matched?.id || null
    }
    if (!slotId) {
      return fail(res, `Pickup slot "${input.contact.time}" is not an active slot. Please choose an available slot.`, 400)
    }
    const slotCheck = await checkSlotAvailability(admin, {
      slotId,
      cityId: pinRec.city_id,
      pickupDate: input.contact.date,
    })
    if (!slotCheck.available) return fail(res, slotCheck.error, 409)

    const { data: modelRec } = await admin
      .from('device_models')
      .select('id, slug, name, series, brand_id, is_active, deleted_at, brands!inner(id, slug, name, is_active, deleted_at)')
      .eq('slug', input.modelSlug)
      .eq('is_active', true)
      .is('deleted_at', null)
      .eq('brands.is_active', true)
      .is('brands.deleted_at', null)
      .maybeSingle()

    if (!modelRec) return fail(res, `Smartphone model "${input.modelSlug}" is unavailable.`, 404)

    const { data: variantRows } = await admin
      .from('device_variants')
      .select('id, model_id, sku, ram_gb, storage_gb, label, base_price, min_price')
      .eq('model_id', modelRec.id)
      .eq('is_active', true)
      .is('deleted_at', null)

    const variantRec = findVariantMatch(variantRows || [], input.variantLabel)
    if (!variantRec) return fail(res, 'Selected device variant is unavailable.', 404)

    const [{ data: activeVersion }, { data: questions }] = await Promise.all([
      admin.from('pricing_versions').select('id, version_number, name').eq('status', 'active').maybeSingle(),
      admin
        .from('assessment_questions')
        .select('id, code, category, question_text, assessment_options(id, code, label, deduction_type, deduction_value)')
        .eq('is_active', true),
    ])
    if (!activeVersion) return fail(res, 'No active pricing version configured.', 503)

    const { data: rules } = await admin
      .from('pricing_rules')
      .select('*')
      .eq('pricing_version_id', activeVersion.id)
      .eq('is_active', true)

    const dbAnswers = mapLegacyAnswersToDbCodes(input.answers || {})
    const valuation = calculateServerValuation({
      variant: {
        id: variantRec.id,
        model_id: modelRec.id,
        brand_id: modelRec.brand_id,
        base_price: variantRec.base_price,
        min_price: variantRec.min_price,
      },
      questions: questions || [],
      pricingRules: rules || [],
      answers: dbAnswers,
    })

    const { data: quotation, error: qErr } = await admin
      .from('quotations')
      .insert({
        quote_reference: generateQuoteReference(),
        customer_id: actor.user.id,
        pricing_version_id: activeVersion.id,
        model_id: modelRec.id,
        variant_id: variantRec.id,
        quote_type: 'ESTIMATE',
        base_price: valuation.base_price,
        total_deductions: valuation.total_deductions,
        total_additions: valuation.total_additions,
        final_amount: valuation.final_amount,
        answers_snapshot: dbAnswers,
        created_by: actor.user.id,
      })
      .select('id')
      .single()
    if (qErr) return fail(res, `Quotation error: ${qErr.message}`, 500)

    if (valuation.items.length > 0) {
      await admin.from('quotation_items').insert(
        valuation.items.map((item) => ({ quotation_id: quotation.id, ...item }))
      )
    }

    const cleanPhone = String(input.contact.mobile).replace(/^\+91/, '').replace(/\D/g, '')
    const assessmentRows = []
    for (const q of questions || []) {
      const code = dbAnswers[q.code]
      if (!code) continue
      const opt = (q.assessment_options || []).find((o) => o.code === code)
      assessmentRows.push({
        question_id: q.id,
        option_id: opt?.id || null,
        answer_value: String(code),
        source: 'customer',
      })
    }

    const orderReference = generateOrderReference()
    const addressSnapshot = {
      line1: input.contact.address,
      line2: '',
      landmark: input.contact.landmark || '',
      pincode: pinRec.code,
    }

    let order = null
    let duplicatePrevented = false
    const rpcResult = await admin.rpc('create_booking_atomic', {
      p_order_reference: orderReference,
      p_customer_id: actor.user.id,
      p_model_id: modelRec.id,
      p_variant_id: variantRec.id,
      p_quotation_id: quotation.id,
      p_estimated_price: valuation.final_amount,
      p_brand_name: modelRec.brands?.name || '',
      p_model_name: modelRec.name || input.modelName,
      p_variant_label: variantRec.label || input.variantLabel,
      p_district_id: pinRec.district_id,
      p_district_name: pinRec.districts?.name || input.contact.district,
      p_city_id: pinRec.city_id,
      p_city_name: pinRec.cities?.name || input.contact.city,
      p_pincode_id: pinRec.id,
      p_pincode: pinRec.code,
      p_answers_snapshot: dbAnswers,
      p_customer_name: input.contact.name,
      p_customer_phone: cleanPhone,
      p_customer_email: input.contact.email || actor.user.email || null,
      p_address_snapshot: addressSnapshot,
      p_pickup_date: input.contact.date,
      p_pickup_slot_id: slotCheck.slot.id,
      p_pickup_slot_label: slotCheck.slot.label,
      p_idempotency_key: idempotencyKey,
      p_assessments: assessmentRows,
    })

    if (!rpcResult.error && rpcResult.data) {
      const row = Array.isArray(rpcResult.data) ? rpcResult.data[0] : rpcResult.data
      duplicatePrevented = Boolean(row?.duplicate_prevented)
      const { data: fetched } = await admin.from('orders').select('*').eq('id', row.order_id).single()
      order = fetched
    } else if (rpcResult.error?.message?.includes('SLOT_FULL')) {
      await admin.from('quotations').delete().eq('id', quotation.id)
      return fail(res, `The "${slotCheck.slot.label}" slot is now full on ${input.contact.date}.`, 409)
    } else if (rpcResult.error && !['PGRST202', '42883'].includes(rpcResult.error.code)) {
      await admin.from('quotations').delete().eq('id', quotation.id)
      return fail(res, rpcResult.error.message, 500)
    } else {
      const { data: inserted, error: insertErr } = await admin
        .from('orders')
        .insert({
          order_reference: orderReference,
          customer_id: actor.user.id,
          model_id: modelRec.id,
          variant_id: variantRec.id,
          initial_quotation_id: quotation.id,
          status: 'NEW_BOOKING',
          estimated_price: valuation.final_amount,
          customer_offer_response: 'PENDING',
          brand_name_snapshot: modelRec.brands?.name || '',
          model_name_snapshot: modelRec.name || input.modelName,
          variant_label_snapshot: variantRec.label || input.variantLabel,
          district_name_snapshot: pinRec.districts?.name || input.contact.district,
          city_name_snapshot: pinRec.cities?.name || input.contact.city,
          pincode_snapshot: pinRec.code,
          assessment_answers_snapshot: dbAnswers,
          customer_name: input.contact.name,
          customer_phone: cleanPhone,
          customer_email: input.contact.email || actor.user.email || null,
          district_id: pinRec.district_id,
          city_id: pinRec.city_id,
          pincode_id: pinRec.id,
          address_snapshot: addressSnapshot,
          pickup_date: input.contact.date,
          pickup_slot_id: slotCheck.slot.id,
          pickup_slot_label: slotCheck.slot.label,
          idempotency_key: idempotencyKey,
        })
        .select('*')
        .single()

      if (insertErr || !inserted) {
        await admin.from('quotations').delete().eq('id', quotation.id)
        return fail(res, `Failed to save booking: ${insertErr?.message}`, 500)
      }
      order = inserted
      if (assessmentRows.length > 0) {
        await admin.from('order_assessments').insert(
          assessmentRows.map((r) => ({ ...r, order_id: order.id }))
        )
      }
      await admin.from('order_status_history').insert({
        order_id: order.id,
        from_status: null,
        to_status: 'NEW_BOOKING',
        actor_id: actor.user.id,
        actor_role: 'customer',
        reason: 'Customer submitted phone-selling booking',
      })
    }

    if (!duplicatePrevented && order) {
      await Promise.all([
        recordAudit({
          actorId: actor.user.id,
          actorRole: 'customer',
          action: 'BOOKING_CREATED',
          entityType: 'orders',
          entityId: order.id,
          afterState: { order_reference: order.order_reference, estimated_price: order.estimated_price },
          ipAddress: ip,
        }),
        enqueueNotification({
          userId: actor.user.id,
          title: `Booking Received (${order.order_reference})`,
          body: `Estimated selling price: INR ${order.estimated_price}. Final offer will be shared after physical inspection.`,
        }),
      ])
    }

    return ok(
      res,
      { order: sanitizeOrderForCustomer(order), serverEstimate: valuation, duplicatePrevented },
      duplicatePrevented ? 200 : 201
    )
  }

  // 13. Public Order Tracking (Strictly sanitized order ref + phone last 4; NO PII leaked)
  if (pathname === '/api/orders/track' && method === 'GET') {
    if (!(await applyRateLimit(res, admin, `track:${ip}`, { limit: 25, windowMs: 60_000 }))) return true
    const rawRef = searchParams.get('reference')
    const ref = sanitizeOrderReference(rawRef)
    const phoneLast4 = searchParams.get('phoneLast4')?.trim()
    if (!ref || !phoneLast4 || !/^\d{4}$/.test(phoneLast4)) {
      return fail(res, 'Provide a valid order reference (letters, numbers, hyphens) and last 4 digits of mobile.', 400)
    }

    // Strict parameterized eq lookup (never raw user interpolation into PostgREST .or())
    const { data: order } = await admin
      .from('orders')
      .select(
        'id, order_reference, status, estimated_price, actual_purchase_price, final_offer_price, customer_offer_response, brand_name_snapshot, model_name_snapshot, variant_label_snapshot, district_name_snapshot, city_name_snapshot, customer_phone, pickup_date, pickup_slot_label, pickup_assignments(status, scheduled_date, slot_label), inspections(status, submitted_at), order_status_history(to_status, reason, created_at)'
      )
      .eq('order_reference', ref)
      .maybeSingle()

    if (!order || !String(order.customer_phone || '').replace(/\D/g, '').endsWith(phoneLast4)) {
      return fail(res, 'Order not found.', 404)
    }

    const pickup = Array.isArray(order.pickup_assignments) ? order.pickup_assignments[0] : order.pickup_assignments
    const insp = Array.isArray(order.inspections) ? order.inspections[0] : order.inspections

    return ok(res, {
      order_reference: order.order_reference,
      status: order.status,
      estimated_price: order.estimated_price,
      actual_purchase_price: order.actual_purchase_price ?? order.final_offer_price,
      customer_offer_response: order.customer_offer_response,
      pickup_date: order.pickup_date,
      pickup_slot_label: order.pickup_slot_label,
      pickup_status: pickup?.status || null,
      inspection_status: insp?.status || null,
      device: {
        brand: order.brand_name_snapshot,
        model: order.model_name_snapshot,
        variant: order.variant_label_snapshot,
      },
      location: {
        district: order.district_name_snapshot,
        city: order.city_name_snapshot,
      },
      timeline: (order.order_status_history || []).sort(
        (a, b) => new Date(a.created_at) - new Date(b.created_at)
      ),
    })
  }

  // 14. Customer Final Offer Accept / Reject
  const offerMatch = pathname.match(/^\/api\/orders\/([^/]+)\/offer-response$/)
  if (offerMatch && method === 'POST') {
    const orderId = offerMatch[1]
    if (!isValidUuid(orderId)) return fail(res, 'Invalid order ID.', 400)
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    if (!(await applyRateLimit(res, admin, `offer-resp:${actor.user.id}`, { limit: 15, windowMs: 60_000 }))) return true

    const parsed = offerResponseSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { data: order } = await admin
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .eq('customer_id', actor.user.id)
      .maybeSingle()

    if (!order) return fail(res, 'Order not found.', 404)

    const target = parsed.data.decision === 'ACCEPT' ? 'OFFER_ACCEPTED' : 'OFFER_REJECTED'
    const reason =
      parsed.data.reason?.trim() ||
      (parsed.data.decision === 'ACCEPT' ? 'Customer accepted final offer' : '')

    const check = validateTransition({ fromStatus: order.status, toStatus: target, isCustomerOwner: true, reason })
    if (!check.valid) return fail(res, check.error, 409)

    const { data: activeOffer } = await admin
      .from('offers')
      .select('*')
      .eq('order_id', order.id)
      .eq('status', 'SENT')
      .order('revision_number', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!activeOffer) return fail(res, 'No active final offer is waiting for a response.', 409)
    if (parsed.data.offerId && activeOffer.id !== parsed.data.offerId) {
      return fail(res, 'This offer revision is no longer current. Please refresh to review the latest offer.', 409)
    }

    const now = new Date().toISOString()
    // Optimistic lock on status='SENT' prevents duplicate concurrent responses
    const { data: updatedOffer, error: offErr } = await admin
      .from('offers')
      .update({
        status: parsed.data.decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED',
        responded_by: actor.user.id,
        response_reason: reason,
        responded_at: now,
      })
      .eq('id', activeOffer.id)
      .eq('status', 'SENT')
      .select('*')
      .maybeSingle()

    if (offErr || !updatedOffer) {
      return fail(res, 'This offer has already been responded to.', 409)
    }

    const nextStatus = parsed.data.decision === 'ACCEPT' ? 'PAYMENT_PENDING' : 'OFFER_REJECTED'
    const { data: updated, error } = await admin
      .from('orders')
      .update({
        status: nextStatus,
        actual_purchase_price: activeOffer.offered_price,
        final_offer_price: activeOffer.offered_price,
        customer_offer_response: parsed.data.decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED',
        offer_responded_at: now,
        offer_rejection_reason: parsed.data.decision === 'REJECT' ? reason : null,
      })
      .eq('id', order.id)
      .select('*')
      .single()

    if (error) return fail(res, error.message, 500)

    await Promise.all([
      admin.from('order_status_history').insert([
        {
          order_id: order.id,
          from_status: order.status,
          to_status: target,
          actor_id: actor.user.id,
          actor_role: 'customer',
          reason,
        },
        ...(parsed.data.decision === 'ACCEPT'
          ? [
              {
                order_id: order.id,
                from_status: 'OFFER_ACCEPTED',
                to_status: 'PAYMENT_PENDING',
                actor_id: actor.user.id,
                actor_role: 'system',
                reason: 'Offer accepted; awaiting payment processing',
              },
            ]
          : []),
      ]),
      recordAudit({
        actorId: actor.user.id,
        actorRole: 'customer',
        action: parsed.data.decision === 'ACCEPT' ? 'CUSTOMER_OFFER_ACCEPTED' : 'CUSTOMER_OFFER_REJECTED',
        entityType: 'offers',
        entityId: activeOffer.id,
        afterState: { order_id: order.id, offered_price: activeOffer.offered_price, decision: parsed.data.decision, reason },
        ipAddress: ip,
      }),
    ])

    return ok(res, { order: sanitizeOrderForCustomer(updated), offer: updatedOffer })
  }

  // 15. Customer Cancel Pickup (ONLY before device collection)
  const cancelMatch = pathname.match(/^\/api\/orders\/([^/]+)\/cancel$/)
  if (cancelMatch && method === 'POST') {
    const orderId = cancelMatch[1]
    if (!isValidUuid(orderId)) return fail(res, 'Invalid order ID.', 400)
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    if (!(await applyRateLimit(res, admin, `cancel:${actor.user.id}`, { limit: 10, windowMs: 60_000 }))) return true

    const parsed = customerCancelSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { data: order } = await admin
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .eq('customer_id', actor.user.id)
      .maybeSingle()

    if (!order) return fail(res, 'Order not found.', 404)

    const check = validateTransition({
      fromStatus: order.status,
      toStatus: 'CANCELLED',
      isCustomerOwner: true,
      reason: parsed.data.reason,
    })
    if (!check.valid) return fail(res, check.error, 409)

    const { data: updated, error } = await admin
      .from('orders')
      .update({ status: 'CANCELLED', cancellation_reason: parsed.data.reason })
      .eq('id', order.id)
      .select('*')
      .single()
    if (error) return fail(res, error.message, 500)

    // Cancel any open pickup assignment cleanly
    const { data: pickup } = await admin
      .from('pickup_assignments')
      .select('id, status')
      .eq('order_id', order.id)
      .maybeSingle()

    if (pickup && !['PICKED_UP', 'CANCELLED'].includes(pickup.status)) {
      await admin
        .from('pickup_assignments')
        .update({ status: 'CANCELLED', failure_reason: parsed.data.reason })
        .eq('id', pickup.id)
      await admin.from('pickup_events').insert({
        pickup_assignment_id: pickup.id,
        order_id: order.id,
        event_type: 'CANCELLED_BY_CUSTOMER',
        notes: parsed.data.reason,
        actor_id: actor.user.id,
      })
    }

    await Promise.all([
      admin.from('order_status_history').insert({
        order_id: order.id,
        from_status: order.status,
        to_status: 'CANCELLED',
        actor_id: actor.user.id,
        actor_role: 'customer',
        reason: parsed.data.reason,
      }),
      recordAudit({
        actorId: actor.user.id,
        actorRole: 'customer',
        action: 'ORDER_CANCELLED_BY_CUSTOMER',
        entityType: 'orders',
        entityId: order.id,
        beforeState: { status: order.status },
        afterState: { status: 'CANCELLED', reason: parsed.data.reason },
        ipAddress: ip,
      }),
    ])

    return ok(res, { order: sanitizeOrderForCustomer(updated) })
  }

  // 16. Customer Reschedule Pickup (ONLY before device collection)
  const rescheduleMatch = pathname.match(/^\/api\/orders\/([^/]+)\/reschedule$/)
  if (rescheduleMatch && method === 'POST') {
    const orderId = rescheduleMatch[1]
    if (!isValidUuid(orderId)) return fail(res, 'Invalid order ID.', 400)
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    if (!(await applyRateLimit(res, admin, `resched:${actor.user.id}`, { limit: 10, windowMs: 60_000 }))) return true

    const parsed = customerRescheduleSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const dateCheck = validatePickupDateRange(parsed.data.pickupDate)
    if (!dateCheck.valid) return fail(res, dateCheck.error, 400)

    const { data: order } = await admin
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .eq('customer_id', actor.user.id)
      .maybeSingle()

    if (!order) return fail(res, 'Order not found.', 404)
    if (!CUSTOMER_RESCHEDULABLE_STATUSES.has(order.status)) {
      return fail(res, 'Pickup cannot be rescheduled once the visit has started or completed.', 409)
    }

    const slotCheck = await checkSlotAvailability(admin, {
      slotId: parsed.data.pickupSlotId,
      cityId: order.city_id,
      pickupDate: parsed.data.pickupDate,
    })
    if (!slotCheck.available) return fail(res, slotCheck.error, 409)

    const { data: updated, error } = await admin
      .from('orders')
      .update({
        pickup_date: parsed.data.pickupDate,
        pickup_slot_id: slotCheck.slot.id,
        pickup_slot_label: slotCheck.slot.label,
      })
      .eq('id', order.id)
      .select('*')
      .single()
    if (error) return fail(res, error.message, 500)

    const { data: pickup } = await admin
      .from('pickup_assignments')
      .select('id, status, rescheduled_count')
      .eq('order_id', order.id)
      .maybeSingle()

    if (pickup && !['PICKED_UP', 'CANCELLED'].includes(pickup.status)) {
      await admin
        .from('pickup_assignments')
        .update({
          scheduled_date: parsed.data.pickupDate,
          slot_label: slotCheck.slot.label,
          status: 'RESCHEDULED',
          rescheduled_count: (pickup.rescheduled_count || 0) + 1,
        })
        .eq('id', pickup.id)
      await admin.from('pickup_events').insert({
        pickup_assignment_id: pickup.id,
        order_id: order.id,
        event_type: 'RESCHEDULED_BY_CUSTOMER',
        notes: `Rescheduled to ${parsed.data.pickupDate} (${slotCheck.slot.label}). ${parsed.data.reason || ''}`.trim(),
        actor_id: actor.user.id,
      })
    }

    await Promise.all([
      admin.from('order_status_history').insert({
        order_id: order.id,
        from_status: order.status,
        to_status: order.status,
        actor_id: actor.user.id,
        actor_role: 'customer',
        reason: `Pickup rescheduled to ${parsed.data.pickupDate} · ${slotCheck.slot.label}`,
      }),
      recordAudit({
        actorId: actor.user.id,
        actorRole: 'customer',
        action: 'PICKUP_RESCHEDULED_BY_CUSTOMER',
        entityType: 'orders',
        entityId: order.id,
        beforeState: { pickup_date: order.pickup_date, pickup_slot_label: order.pickup_slot_label },
        afterState: { pickup_date: parsed.data.pickupDate, pickup_slot_label: slotCheck.slot.label },
        ipAddress: ip,
      }),
    ])

    return ok(res, { order: sanitizeOrderForCustomer(updated) })
  }

  // 17. Customer Support Tickets (Strict customer ownership; internal notes hidden)
  if (pathname === '/api/support') {
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)

    if (method === 'GET') {
      const { data, error } = await admin
        .from('support_tickets')
        .select(
          'id, ticket_number, subject, category, priority, status, order_id, created_at, updated_at, orders(id, order_reference, model_name_snapshot), support_messages(id, body, is_internal, created_at, sender:profiles!support_messages_sender_id_fkey(id, full_name, user_type))'
        )
        .eq('customer_id', actor.user.id)
        .order('updated_at', { ascending: false })
        .limit(50)
      if (error) return fail(res, error.message, 500)
      const sanitized = (data || []).map((t) => ({
        ...t,
        support_messages: (t.support_messages || [])
          .filter((m) => !m.is_internal)
          .sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
      }))
      return ok(res, sanitized)
    }

    if (method === 'POST') {
      if (!(await applyRateLimit(res, admin, `support:${actor.user.id}`, { limit: 10, windowMs: 300_000 }))) return true
      const parsed = supportTicketCreateSchema.safeParse(await readJsonBody(req))
      if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

      if (parsed.data.orderId) {
        const { data: ownOrder } = await admin
          .from('orders')
          .select('id')
          .eq('id', parsed.data.orderId)
          .eq('customer_id', actor.user.id)
          .maybeSingle()
        if (!ownOrder) return fail(res, 'Selected order does not belong to your account.', 403)
      }

      const { data: ticket, error } = await admin
        .from('support_tickets')
        .insert({
          ticket_number: generateTicketNumber(),
          customer_id: actor.user.id,
          order_id: parsed.data.orderId || null,
          subject: parsed.data.subject,
          category: parsed.data.category,
          priority: parsed.data.priority,
          status: 'OPEN',
        })
        .select('*')
        .single()
      if (error) return fail(res, error.message, 500)

      await admin.from('support_messages').insert({
        ticket_id: ticket.id,
        sender_id: actor.user.id,
        is_internal: false,
        body: parsed.data.message,
      })

      await recordAudit({
        actorId: actor.user.id,
        actorRole: 'customer',
        action: 'SUPPORT_TICKET_CREATED',
        entityType: 'support_tickets',
        entityId: ticket.id,
        afterState: { ticket_number: ticket.ticket_number, category: ticket.category },
        ipAddress: ip,
      })
      return ok(res, ticket, 201)
    }
  }

  const supportMsgMatch = pathname.match(/^\/api\/support\/([^/]+)\/messages$/)
  if (supportMsgMatch && method === 'POST') {
    const ticketId = supportMsgMatch[1]
    if (!isValidUuid(ticketId)) return fail(res, 'Invalid ticket ID.', 400)
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)
    if (!(await applyRateLimit(res, admin, `support-msg:${actor.user.id}`, { limit: 20, windowMs: 60_000 }))) return true

    const parsed = supportMessageSchema.safeParse(await readJsonBody(req))
    if (!parsed.success) return fail(res, 'Validation failed.', 400, parsed.error.flatten())

    const { data: ticket } = await admin
      .from('support_tickets')
      .select('id, customer_id, status')
      .eq('id', ticketId)
      .eq('customer_id', actor.user.id)
      .maybeSingle()

    if (!ticket) return fail(res, 'Support ticket not found.', 404)
    if (ticket.status === 'CLOSED') return fail(res, 'Closed tickets cannot receive new replies.', 409)

    const { data: msg, error } = await admin
      .from('support_messages')
      .insert({
        ticket_id: ticket.id,
        sender_id: actor.user.id,
        is_internal: false,
        body: parsed.data.body,
      })
      .select('id, body, created_at')
      .single()
    if (error) return fail(res, error.message, 500)

    if (ticket.status === 'AWAITING_CUSTOMER') {
      await admin.from('support_tickets').update({ status: 'OPEN' }).eq('id', ticket.id)
    }
    return ok(res, msg, 201)
  }

  // 18. Authenticated Order Details (Strict Owner vs Authorized Staff Projection)
  const orderDetailMatch = pathname.match(/^\/api\/orders\/([^/]+)$/)
  if (orderDetailMatch && method === 'GET') {
    const orderId = orderDetailMatch[1]
    const actor = await getActorFromRequest(req)
    if (!actor.user) return fail(res, 'Authentication required.', 401)

    let q = admin
      .from('orders')
      .select(
        '*, device_models(name, slug, image_url, brands(name)), device_variants(label), districts(name), cities(name), pincodes(code), pickup_assignments(*), offers(*), order_status_history(*), inspections(*), payments(*)'
      )
    if (isValidUuid(orderId)) {
      q = q.eq('id', orderId)
    } else {
      const ref = sanitizeOrderReference(orderId)
      if (!ref) return fail(res, 'Invalid order identifier.', 400)
      q = q.eq('order_reference', ref)
    }
    const { data: order } = await q.maybeSingle()
    if (!order) return fail(res, 'Order not found.', 404)

    const isOwner = order.customer_id === actor.user.id
    const pickupRec = Array.isArray(order.pickup_assignments) ? order.pickup_assignments[0] : order.pickup_assignments
    const inspRec = Array.isArray(order.inspections) ? order.inspections[0] : order.inspections

    const isAuthorizedEmployee =
      actor.profile?.user_type === 'employee' &&
      actor.profile?.is_active &&
      ((hasPermissionInSet(actor.roles, actor.permissions, 'orders.view') &&
        canAccessLocationScope({
          roles: actor.roles,
          cityAssignments: actor.cityAssignments,
          districtId: order.district_id,
          cityId: order.city_id,
        })) ||
        pickupRec?.agent_id === actor.user.id ||
        inspRec?.inspector_id === actor.user.id)

    if (!isOwner && !isAuthorizedEmployee) {
      return fail(res, 'Forbidden: You do not have access to this booking.', 403)
    }

    if (isOwner && !isAuthorizedEmployee) {
      return ok(res, sanitizeOrderForCustomer(order))
    }

    return ok(res, {
      ...order,
      imei_masked: formatMaskedImeiFromLast4(order.imei_last4 || inspRec?.imei_last4),
      offers: (order.offers || []).sort((a, b) => b.revision_number - a.revision_number),
      order_status_history: (order.order_status_history || []).sort(
        (a, b) => new Date(a.created_at) - new Date(b.created_at)
      ),
    })
  }

  return false
}
