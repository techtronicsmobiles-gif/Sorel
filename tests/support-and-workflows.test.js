import fs from 'fs'
import path from 'path'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { validatePickupTransition } from '@/lib/order-state-machine'
import { sanitizeOrderReference, sanitizePostgrestSearch, validateUploadMetadata } from '@/lib/security'
import { enforceRateLimit } from '../api/_lib/rate-limit.js'

// ============================================================================
// 1. Regression Test: Zero Ambiguous PostgREST Multi-FK Embeds (PGRST201)
// ============================================================================
describe('Regression: PostgREST Disambiguated Foreign-Key Embeds', () => {
  const apiFiles = [
    'api/_lib/admin-routes.js',
    'api/_lib/admin-catalogue-routes.js',
    'api/_lib/customer-routes.js',
    'api/_lib/server.js',
  ]

  it('never embeds support_tickets from profiles without explicit FK constraint hint', () => {
    for (const rel of apiFiles) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8')
      // Match raw `support_tickets(` without `!support_tickets_customer_id_fkey` or `!support_tickets_assigned_to_fkey`
      const badEmbed = /from\(['"]profiles['"]\)[\s\S]{0,400}?\.select\([\s\S]{0,400}?[^!]support_tickets\(/g
      expect(src.match(badEmbed), `Ambiguous support_tickets embed found in ${rel}`).toBeNull()
    }
  })

  it('never embeds user_roles from profiles without explicit user_roles_user_id_fkey hint', () => {
    for (const rel of apiFiles) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8')
      const badEmbed = /from\(['"]profiles['"]\)[\s\S]{0,400}?\.select\([\s\S]{0,400}?[^!]user_roles\(/g
      expect(src.match(badEmbed), `Ambiguous user_roles embed found in ${rel}`).toBeNull()
    }
  })

  it('disambiguates customer and assignee profiles on support_tickets queries', () => {
    const adminSrc = fs.readFileSync(path.resolve(process.cwd(), 'api/_lib/admin-routes.js'), 'utf8')
    expect(adminSrc).toContain('support_tickets!support_tickets_customer_id_fkey')
    expect(adminSrc).toContain('customer:profiles!support_tickets_customer_id_fkey')
    expect(adminSrc).toContain('assignee:profiles!support_tickets_assigned_to_fkey')
    expect(adminSrc).toContain('sender:profiles!support_messages_sender_id_fkey')
    expect(adminSrc).toContain('user_roles!user_roles_user_id_fkey')
  })
})

// ============================================================================
// 2. Pickup State Machine, Sanitization, Upload Validation & Rate Limiter
// ============================================================================
describe('Pickup Lifecycle, Sanitization, Upload Validation & Rate Limiter', () => {
  it('enforces valid pickup transitions and requires reasons on FAILED / CANCELLED', () => {
    expect(validatePickupTransition({ fromStatus: 'SCHEDULED', toStatus: 'EN_ROUTE' }).valid).toBe(true)
    expect(validatePickupTransition({ fromStatus: 'EN_ROUTE', toStatus: 'PICKED_UP' }).valid).toBe(true)
    expect(validatePickupTransition({ fromStatus: 'PICKED_UP', toStatus: 'ASSIGNED' }).valid).toBe(false)
    expect(validatePickupTransition({ fromStatus: 'CANCELLED', toStatus: 'SCHEDULED' }).valid).toBe(false)
    expect(validatePickupTransition({ fromStatus: 'SCHEDULED', toStatus: 'FAILED', reason: '' }).valid).toBe(false)
    expect(validatePickupTransition({ fromStatus: 'SCHEDULED', toStatus: 'FAILED', reason: 'Customer not home' }).valid).toBe(true)
  })

  it('blocks PostgREST filter injection in order references and search terms', () => {
    expect(sanitizeOrderReference('SRL-261220-AB12C')).toBe('SRL-261220-AB12C')
    expect(sanitizeOrderReference('SRL-1,id.neq.0')).toBeNull()
    expect(sanitizeOrderReference('SRL-1)(status.eq.PAID')).toBeNull()
    expect(sanitizePostgrestSearch('iPhone 15,status.eq.PAID%()')).toBe('iPhone 15 status.eq.PAID')
  })

  it('validates inspection upload MIME types and file size bounds', () => {
    expect(validateUploadMetadata({ contentType: 'image/jpeg', fileSizeBytes: 500_000 }).valid).toBe(true)
    expect(validateUploadMetadata({ contentType: 'application/pdf', fileSizeBytes: 100_000 }).valid).toBe(false)
    expect(validateUploadMetadata({ contentType: 'image/png', fileSizeBytes: 15 * 1024 * 1024 }).valid).toBe(false)
    expect(validateUploadMetadata({ contentType: 'image/webp', fileSizeBytes: 0 }).valid).toBe(false)
  })

  it('uses PostgreSQL RPC for distributed rate limiting when available and blocks after limit', async () => {
    const rpcMock = vi.fn().mockResolvedValueOnce({
      data: [{ allowed: true, remaining: 4, reset_at: new Date(Date.now() + 60_000).toISOString() }],
      error: null,
    }).mockResolvedValueOnce({
      data: [{ allowed: false, remaining: 0, reset_at: new Date(Date.now() + 45_000).toISOString() }],
      error: null,
    })

    const fakeAdmin = { rpc: rpcMock }
    const first = await enforceRateLimit(fakeAdmin, 'booking:test-ip', { limit: 5, windowMs: 60_000 })
    expect(first.allowed).toBe(true)
    expect(first.backend).toBe('postgres-rpc')

    const second = await enforceRateLimit(fakeAdmin, 'booking:test-ip', { limit: 5, windowMs: 60_000 })
    expect(second.allowed).toBe(false)
    expect(second.retryAfterSeconds).toBeGreaterThan(0)
  })
})

// ============================================================================
// 3. End-to-End Mocked API Workflow Tests (Auth, Isolation, Booking, Pickup,
//    Inspection, Offer Response, Payment, Inventory, Support Tickets)
// ============================================================================
const UUIDS = {
  custA: '11111111-1111-4111-8111-111111111111',
  custB: '22222222-2222-4222-8222-222222222222',
  admin: '33333333-3333-4333-8333-333333333333',
  agent: '44444444-4444-4444-8444-444444444444',
  order1: '55555555-5555-4555-8555-555555555555',
  quote1: '66666666-6666-4666-8666-666666666666',
  model1: '77777777-7777-4777-8777-777777777777',
  variant1: '88888888-8888-4888-8888-888888888888',
  district1: '99999999-9999-4999-8999-999999999999',
  city1: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  pin1: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  slot1: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  offer1: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  pickup1: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  ticket1: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  photo1: '12121212-1212-4121-8121-121212121212',
}

function createMockSupabase(initialState) {
  const db = initialState

  function makeBuilder(table) {
    const state = {
      table,
      selectCols: '*',
      filters: [],
      inFilters: [],
      notFilters: [],
      isFilters: [],
      op: 'select',
      payload: null,
      countMode: false,
      headOnly: false,
      singleMode: null,
    }

    const execute = async () => {
      // Simulate real PostgREST PGRST201 error if ambiguous embed is ever sent!
      if (state.table === 'profiles' && /(?<!!)support_tickets\(/.test(state.selectCols)) {
        return {
          data: null,
          error: {
            code: 'PGRST201',
            message: "Could not embed because more than one relationship was found for 'profiles' and 'support_tickets'",
          },
        }
      }
      if (state.table === 'profiles' && /(?<!!)user_roles\(/.test(state.selectCols)) {
        return {
          data: null,
          error: {
            code: 'PGRST201',
            message: "Could not embed because more than one relationship was found for 'profiles' and 'user_roles'",
          },
        }
      }

      const rows = db[state.table] || []
      const matches = (r) => {
        for (const [k, v] of state.filters) {
          if (k.includes('.')) continue
          if (r[k] !== v) return false
        }
        for (const [k, arr] of state.inFilters) {
          if (!arr.includes(r[k])) return false
        }
        for (const [k, v] of state.isFilters) {
          if (v === null && r[k] != null) return false
        }
        return true
      }

      if (state.op === 'insert' || state.op === 'upsert') {
        const list = Array.isArray(state.payload) ? state.payload : [state.payload]
        const created = list.map((item, idx) => ({
          id: item.id || `${state.table}-${Date.now()}-${idx}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...item,
        }))
        db[state.table] = db[state.table] || []
        for (const row of created) {
          const existingIdx = db[state.table].findIndex((r) => r.id === row.id || (row.order_id && state.table === 'inventory' && r.order_id === row.order_id))
          if (state.op === 'upsert' && existingIdx >= 0) db[state.table][existingIdx] = { ...db[state.table][existingIdx], ...row }
          else db[state.table].push(row)
        }
        const out = state.singleMode ? created[0] : created
        return { data: out, error: null }
      }

      if (state.op === 'update') {
        const updated = []
        for (const r of rows) {
          if (matches(r)) {
            Object.assign(r, state.payload, { updated_at: new Date().toISOString() })
            updated.push(r)
          }
        }
        return { data: state.singleMode ? updated[0] || null : updated, error: null }
      }

      if (state.op === 'delete') {
        db[state.table] = rows.filter((r) => !matches(r))
        return { data: null, error: null }
      }

      const filtered = rows.filter(matches)
      if (state.headOnly) return { data: null, count: filtered.length, error: null }
      if (state.singleMode === 'single') {
        return filtered[0] ? { data: filtered[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'Not found' } }
      }
      if (state.singleMode === 'maybeSingle') {
        return { data: filtered[0] || null, error: null }
      }
      return { data: filtered, count: filtered.length, error: null }
    }

    const builder = {
      select(cols = '*', opts = {}) {
        state.selectCols = cols
        if (opts.count) state.countMode = true
        if (opts.head) state.headOnly = true
        return builder
      },
      insert(payload) { state.op = 'insert'; state.payload = payload; return builder },
      upsert(payload) { state.op = 'upsert'; state.payload = payload; return builder },
      update(payload) { state.op = 'update'; state.payload = payload; return builder },
      delete() { state.op = 'delete'; return builder },
      eq(k, v) { state.filters.push([k, v]); return builder },
      in(k, arr) { state.inFilters.push([k, arr]); return builder },
      not(k, op, v) { state.notFilters.push([k, op, v]); return builder },
      is(k, v) { state.isFilters.push([k, v]); return builder },
      gte() { return builder },
      lte() { return builder },
      ilike() { return builder },
      or() { return builder },
      order() { return builder },
      limit() { return builder },
      range() { return builder },
      single() { state.singleMode = 'single'; return execute() },
      maybeSingle() { state.singleMode = 'maybeSingle'; return execute() },
      then(resolve, reject) { return execute().then(resolve, reject) },
    }
    return builder
  }

  return {
    from: (table) => makeBuilder(table),
    rpc: vi.fn(async (name) => {
      if (name === 'check_rate_limit') {
        return { data: [{ allowed: true, remaining: 29, reset_at: new Date(Date.now() + 60_000).toISOString() }], error: null }
      }
      return { data: null, error: { code: 'PGRST202', message: 'Function not found' } }
    }),
    storage: {
      from: () => ({
        createSignedUploadUrl: vi.fn(async (p) => ({ data: { signedUrl: `https://storage.example/${p}`, token: 'tok' }, error: null })),
        createSignedUrl: vi.fn(async (p) => ({ data: { signedUrl: `https://signed.example/${p}?exp=120` }, error: null })),
        remove: vi.fn(async () => ({ error: null })),
      }),
      listBuckets: vi.fn(async () => ({ data: [], error: null })),
    },
    auth: {
      getUser: vi.fn(async (token) => {
        if (token === 'token-cust-a') return { data: { user: { id: UUIDS.custA, email: 'a@example.com' } }, error: null }
        if (token === 'token-cust-b') return { data: { user: { id: UUIDS.custB, email: 'b@example.com' } }, error: null }
        if (token === 'token-admin') return { data: { user: { id: UUIDS.admin, email: 'admin@sorel.in' } }, error: null }
        return { data: { user: null }, error: { message: 'Invalid token' } }
      }),
    },
  }
}

let activeMockClient = null

function resolveMockActor(req) {
  const auth = String(req.headers.authorization || '')
  if (auth === 'Bearer token-cust-a') {
    return {
      configured: true,
      user: { id: UUIDS.custA, email: 'a@example.com' },
      profile: { id: UUIDS.custA, full_name: 'Customer A', user_type: 'customer', is_active: true },
      roles: [],
      permissions: [],
      cityAssignments: [],
    }
  }
  if (auth === 'Bearer token-cust-b') {
    return {
      configured: true,
      user: { id: UUIDS.custB, email: 'b@example.com' },
      profile: { id: UUIDS.custB, full_name: 'Customer B', user_type: 'customer', is_active: true },
      roles: [],
      permissions: [],
      cityAssignments: [],
    }
  }
  if (auth === 'Bearer token-admin') {
    return {
      configured: true,
      user: { id: UUIDS.admin, email: 'admin@sorel.in' },
      profile: { id: UUIDS.admin, full_name: 'Super Admin', user_type: 'employee', is_active: true },
      roles: ['super_admin'],
      permissions: ['*'],
      cityAssignments: [],
    }
  }
  return { configured: true, user: null, profile: null, roles: [], permissions: [], cityAssignments: [] }
}

vi.mock('../api/_lib/server.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    isServerSupabaseConfigured: () => true,
    getAdminClient: () => activeMockClient,
    recordAudit: vi.fn(async () => {}),
    enqueueNotification: vi.fn(async () => {}),
    getActorFromRequest: vi.fn(async (req) => resolveMockActor(req)),
    requireEmployee: vi.fn(async (req, res) => {
      const actor = resolveMockActor(req)
      if (!actor.user) {
        actual.fail(res, 'Authentication required.', 401)
        return null
      }
      if (!actor.profile || actor.profile.user_type !== 'employee' || !actor.profile.is_active) {
        actual.fail(res, 'Forbidden: Employee privileges required.', 403)
        return null
      }
      return actor
    }),
  }
})

const { default: handler } = await import('../api/[...route].js')

function callApi({ method = 'GET', url, headers = {}, body = undefined }) {
  return new Promise((resolve) => {
    const resHeaders = {}
    const res = {
      statusCode: 200,
      headersSent: false,
      setHeader(k, v) { resHeaders[k.toLowerCase()] = v },
      end(chunk) {
        this.headersSent = true
        resolve({
          status: this.statusCode,
          headers: resHeaders,
          body: chunk ? JSON.parse(String(chunk)) : null,
        })
      },
    }
    handler({ method, url, headers: { host: 'localhost', ...headers }, body }, res)
  })
}

describe('End-to-End Customer & Admin API Workflow Verification', () => {
  let db

  beforeEach(() => {
    const futureDate = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
    db = {
      profiles: [
        { id: UUIDS.custA, full_name: 'Customer A', email: 'a@example.com', phone: '9876543210', user_type: 'customer', is_active: true, deleted_at: null, created_at: new Date().toISOString() },
        { id: UUIDS.custB, full_name: 'Customer B', email: 'b@example.com', phone: '9876500000', user_type: 'customer', is_active: true, deleted_at: null, created_at: new Date().toISOString() },
        { id: UUIDS.agent, full_name: 'Pickup Agent 1', email: 'agent@sorel.in', phone: '9876511111', user_type: 'employee', is_active: true, deleted_at: null, created_at: new Date().toISOString(), user_roles: [{ is_active: true, roles: { code: 'pickup_agent', name: 'Pickup Agent' } }] },
      ],
      quotations: [
        {
          id: UUIDS.quote1,
          customer_id: UUIDS.custA,
          model_id: UUIDS.model1,
          variant_id: UUIDS.variant1,
          final_amount: 42000,
          answers_snapshot: { display_condition: 'flawless' },
          expires_at: new Date(Date.now() + 86400_000).toISOString(),
          device_models: { id: UUIDS.model1, name: 'iPhone 15', is_active: true, deleted_at: null, brands: { name: 'Apple', is_active: true, deleted_at: null } },
          device_variants: { id: UUIDS.variant1, label: '128 GB', is_active: true, deleted_at: null },
        },
      ],
      pincodes: [
        { id: UUIDS.pin1, code: '629001', city_id: UUIDS.city1, district_id: UUIDS.district1, is_serviceable: true, cities: { id: UUIDS.city1, name: 'Nagercoil', is_active: true }, districts: { id: UUIDS.district1, name: 'Kanyakumari', is_active: true } },
      ],
      pickup_slots: [
        { id: UUIDS.slot1, city_id: null, label: '10:00 AM - 01:00 PM', max_bookings: 2, is_active: true },
      ],
      orders: [
        {
          id: UUIDS.order1,
          order_reference: 'SRL-261220-TEST1',
          customer_id: UUIDS.custA,
          model_id: UUIDS.model1,
          variant_id: UUIDS.variant1,
          status: 'OFFER_SENT',
          estimated_price: 42000,
          actual_purchase_price: 39500,
          final_offer_price: 39500,
          customer_offer_response: 'PENDING',
          customer_name: 'Customer A',
          customer_phone: '9876543210',
          district_id: UUIDS.district1,
          city_id: UUIDS.city1,
          pincode_id: UUIDS.pin1,
          pickup_date: futureDate,
          pickup_slot_id: UUIDS.slot1,
          pickup_slot_label: '10:00 AM - 01:00 PM',
          internal_notes: 'SECRET STAFF NOTE',
          imei_hash: 'secret-hash',
          imei_last4: '7518',
          inspections: {
            id: 'insp-1',
            status: 'SUBMITTED',
            display_condition: 'Minor scratch',
            body_condition: 'Clean',
            battery_health_pct: 89,
            imei_verified: true,
            imei_hash: 'secret-hash',
            internal_remarks: 'DO NOT EXPOSE TO CUSTOMER',
          },
          offers: [
            { id: UUIDS.offer1, order_id: UUIDS.order1, revision_number: 1, estimated_price_snapshot: 42000, offered_price: 39500, status: 'SENT' },
          ],
          payments: [],
          order_status_history: [],
        },
      ],
      offers: [
        { id: UUIDS.offer1, order_id: UUIDS.order1, revision_number: 1, estimated_price_snapshot: 42000, offered_price: 39500, status: 'SENT' },
      ],
      pickup_assignments: [
        {
          id: UUIDS.pickup1,
          order_id: UUIDS.order1,
          agent_id: UUIDS.agent,
          district_id: UUIDS.district1,
          city_id: UUIDS.city1,
          scheduled_date: futureDate,
          slot_label: '10:00 AM - 01:00 PM',
          status: 'SCHEDULED',
          rescheduled_count: 0,
          orders: { id: UUIDS.order1, status: 'VISIT_SCHEDULED', district_id: UUIDS.district1, city_id: UUIDS.city1 },
        },
      ],
      pickup_events: [],
      inspections: [],
      inspection_photos: [
        {
          id: UUIDS.photo1,
          order_id: UUIDS.order1,
          storage_bucket: 'inspection-evidence',
          storage_path: `orders/${UUIDS.order1}/front-123.jpg`,
          photo_type: 'front',
          orders: { district_id: UUIDS.district1, city_id: UUIDS.city1 },
        },
      ],
      payments: [],
      inventory: [],
      order_status_history: [],
      support_tickets: [
        { id: UUIDS.ticket1, ticket_number: 'SRT-261220-AA11', customer_id: UUIDS.custA, subject: 'Pickup time question', status: 'OPEN', priority: 'normal', support_messages: [{ id: 'm1', body: 'Public msg', is_internal: false, created_at: new Date().toISOString() }, { id: 'm2', body: 'SECRET INTERNAL NOTE', is_internal: true, created_at: new Date().toISOString() }] },
      ],
      support_messages: [],
    }
    activeMockClient = createMockSupabase(db)
  })

  it('GET /api/admin/customers and /api/admin/employees succeed without PGRST201 ambiguity error', async () => {
    const custRes = await callApi({
      method: 'GET',
      url: '/api/admin/customers',
      headers: { authorization: 'Bearer token-admin' },
    })
    expect(custRes.status).toBe(200)
    expect(custRes.body.ok).toBe(true)

    const empRes = await callApi({
      method: 'GET',
      url: '/api/admin/employees',
      headers: { authorization: 'Bearer token-admin' },
    })
    expect(empRes.status).toBe(200)
    expect(empRes.body.ok).toBe(true)
  })

  it('prevents Customer B from accessing Customer A order and strips internal notes/remarks for Customer A', async () => {
    const forbidden = await callApi({
      method: 'GET',
      url: `/api/orders/${UUIDS.order1}`,
      headers: { authorization: 'Bearer token-cust-b' },
    })
    expect(forbidden.status).toBe(403)

    const own = await callApi({
      method: 'GET',
      url: `/api/orders/${UUIDS.order1}`,
      headers: { authorization: 'Bearer token-cust-a' },
    })
    expect(own.status).toBe(200)
    expect(own.headers['cache-control']).toBe('no-store, private')
    expect(own.body.data.internal_notes).toBeUndefined()
    expect(own.body.data.imei_hash).toBeUndefined()
    expect(own.body.data.inspection_summary.display_condition).toBe('Minor scratch')
    expect(own.body.data.inspection_summary.internal_remarks).toBeUndefined()
  })

  it('isolates customer support tickets and strips internal staff notes from customer responses', async () => {
    const custATickets = await callApi({
      method: 'GET',
      url: '/api/support',
      headers: { authorization: 'Bearer token-cust-a' },
    })
    expect(custATickets.status).toBe(200)
    expect(custATickets.body.data).toHaveLength(1)
    expect(custATickets.body.data[0].support_messages).toHaveLength(1)
    expect(custATickets.body.data[0].support_messages[0].body).toBe('Public msg')

    const custBReply = await callApi({
      method: 'POST',
      url: `/api/support/${UUIDS.ticket1}/messages`,
      headers: { authorization: 'Bearer token-cust-b' },
      body: { body: 'Unauthorized reply' },
    })
    expect(custBReply.status).toBe(404)
  })

  it('rejects unauthenticated booking creation, invalid pincodes, and prevents duplicate idempotent bookings', async () => {
    const futureDate = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10)
    const unauth = await callApi({
      method: 'POST',
      url: '/api/bookings',
      body: { quotationId: UUIDS.quote1 },
    })
    expect(unauth.status).toBe(401)

    const badPin = await callApi({
      method: 'POST',
      url: '/api/bookings',
      headers: { authorization: 'Bearer token-cust-a' },
      body: {
        quotationId: UUIDS.quote1,
        customerName: 'Customer A',
        customerPhone: '9876543210',
        addressLine1: '12 Main Road',
        districtId: UUIDS.district1,
        cityId: UUIDS.city1,
        pincode: '110001',
        pickupDate: futureDate,
        pickupSlotId: UUIDS.slot1,
        idempotencyKey: 'idemp-test-123456',
      },
    })
    expect(badPin.status).toBe(400)

    const validPayload = {
      quotationId: UUIDS.quote1,
      customerName: 'Customer A',
      customerPhone: '9876543210',
      addressLine1: '12 Main Road, Nagercoil',
      districtId: UUIDS.district1,
      cityId: UUIDS.city1,
      pincode: '629001',
      pickupDate: futureDate,
      pickupSlotId: UUIDS.slot1,
      idempotencyKey: 'idemp-unique-999999',
    }
    const created = await callApi({
      method: 'POST',
      url: '/api/bookings',
      headers: { authorization: 'Bearer token-cust-a' },
      body: validPayload,
    })
    expect(created.status).toBe(201)

    const duplicate = await callApi({
      method: 'POST',
      url: '/api/bookings',
      headers: { authorization: 'Bearer token-cust-a' },
      body: validPayload,
    })
    expect(duplicate.status).toBe(200)
    expect(duplicate.body.data.duplicatePrevented).toBe(true)
  })

  it('rejects PostgREST injection in GET /api/orders/track', async () => {
    const injected = await callApi({
      method: 'GET',
      url: '/api/orders/track?reference=SRL-1,status.eq.PAID&phoneLast4=3210',
    })
    expect(injected.status).toBe(400)
  })

  it('blocks customer access to private inspection upload/download URLs and validates upload limits', async () => {
    const custDenied = await callApi({
      method: 'POST',
      url: '/api/admin/inspections/upload-url',
      headers: { authorization: 'Bearer token-cust-a' },
      body: { action: 'download', photoId: UUIDS.photo1 },
    })
    expect(custDenied.status).toBe(403)

    const badMime = await callApi({
      method: 'POST',
      url: '/api/admin/inspections/upload-url',
      headers: { authorization: 'Bearer token-admin' },
      body: { action: 'upload', orderId: UUIDS.order1, photoType: 'front', contentType: 'text/html', fileSizeBytes: 1000 },
    })
    expect(badMime.status).toBe(400)

    const signed = await callApi({
      method: 'POST',
      url: '/api/admin/inspections/upload-url',
      headers: { authorization: 'Bearer token-admin' },
      body: { action: 'download', photoId: UUIDS.photo1 },
    })
    expect(signed.status).toBe(200)
    expect(signed.body.data.expiresInSeconds).toBe(120)
  })

  it('completes final offer acceptance, prevents duplicate responses, records manual payment, blocks duplicate payment, and updates inventory', async () => {
    // Customer A accepts final offer
    const accept = await callApi({
      method: 'POST',
      url: `/api/orders/${UUIDS.order1}/offer-response`,
      headers: { authorization: 'Bearer token-cust-a' },
      body: { decision: 'ACCEPT', offerId: UUIDS.offer1 },
    })
    expect(accept.status).toBe(200)
    expect(accept.body.data.order.status).toBe('PAYMENT_PENDING')

    // Duplicate response rejected
    const dupAccept = await callApi({
      method: 'POST',
      url: `/api/orders/${UUIDS.order1}/offer-response`,
      headers: { authorization: 'Bearer token-cust-a' },
      body: { decision: 'ACCEPT', offerId: UUIDS.offer1 },
    })
    expect(dupAccept.status).toBe(409)

    // Admin records manual payment & completes purchase -> inventory created
    const payRes = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.order1}/payment`,
      headers: { authorization: 'Bearer token-admin' },
      body: {
        amount: 39500,
        method: 'UPI',
        transactionReference: 'UTR20261220001',
        paymentDate: '2026-12-20',
        status: 'PAID',
        completePurchase: true,
      },
    })
    expect(payRes.status).toBe(201)
    expect(payRes.body.data.payment.is_manual).toBe(true)
    expect(payRes.body.data.orderStatus).toBe('PURCHASE_COMPLETED')
    expect(db.inventory).toHaveLength(1)
    expect(db.inventory[0].acquired_price).toBe(39500)

    // Duplicate completed payment blocked (order is PURCHASE_COMPLETED and PAID row exists)
    const dupPay = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.order1}/payment`,
      headers: { authorization: 'Bearer token-admin' },
      body: {
        amount: 39500,
        method: 'UPI',
        transactionReference: 'UTR20261220002',
        paymentDate: '2026-12-20',
        status: 'PAID',
      },
    })
    expect(dupPay.status).toBe(409)
  })

  it('updates pickup progress, rejects invalid pickup transitions, and records pickup_events', async () => {
    const badFail = await callApi({
      method: 'PATCH',
      url: '/api/admin/pickups',
      headers: { authorization: 'Bearer token-admin' },
      body: { id: UUIDS.pickup1, status: 'FAILED', failureReason: '' },
    })
    expect(badFail.status).toBe(409)

    const pickedUp = await callApi({
      method: 'PATCH',
      url: '/api/admin/pickups',
      headers: { authorization: 'Bearer token-admin' },
      body: { id: UUIDS.pickup1, status: 'PICKED_UP', notes: 'Collected at doorstep' },
    })
    expect(pickedUp.status).toBe(200)
    expect(db.pickup_events).toHaveLength(1)
    expect(db.pickup_events[0].event_type).toBe('PICKED_UP')

    // Terminal pickup cannot revert to ASSIGNED
    const invalidRevert = await callApi({
      method: 'PATCH',
      url: '/api/admin/pickups',
      headers: { authorization: 'Bearer token-admin' },
      body: { id: UUIDS.pickup1, status: 'ASSIGNED' },
    })
    expect(invalidRevert.status).toBe(409)
  })

  it('rejects oversized request bodies with 413 Payload Too Large', async () => {
    const huge = 'x'.repeat(1_200_000)
    const res = await callApi({
      method: 'POST',
      url: '/api/quotations',
      body: huge,
    })
    expect(res.status).toBe(413)
  })
})
