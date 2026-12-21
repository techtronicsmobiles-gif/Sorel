import fs from 'fs'
import path from 'path'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INSPECTION_STATUSES, INSPECTION_STATUS_META } from '@/lib/order-state-machine'
import { inspectionSaveSchema } from '@/lib/validation'

const UUIDS = {
  admin: '33333333-3333-4333-8333-333333333333',
  inspector1: '44444444-4444-4444-8444-444444444441',
  inspector2: '44444444-4444-4444-8444-444444444442',
  orderVisited: '55555555-5555-4555-8555-555555555501',
  orderAssigned: '55555555-5555-4555-8555-555555555502',
  orderOther: '55555555-5555-4555-8555-555555555503',
  orderPrePickup: '55555555-5555-4555-8555-555555555504',
  orderAccepted: '55555555-5555-4555-8555-555555555505',
  inspAssigned: '66666666-6666-4666-8666-666666666601',
  inspOther: '66666666-6666-4666-8666-666666666602',
  photoAssigned: '77777777-7777-4777-8777-777777777701',
  photoOther: '77777777-7777-4777-8777-777777777702',
  district1: '99999999-9999-4999-8999-999999999991',
  city1: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
}

function createMockSupabase(db, { storageRemoveError = null } = {}) {
  const removeSpy = vi.fn(async () => ({ error: storageRemoveError }))

  function makeBuilder(table) {
    const state = {
      table,
      filters: [],
      inFilters: [],
      isFilters: [],
      op: 'select',
      payload: null,
      singleMode: null,
    }

    const execute = async () => {
      const rows = db[state.table] || []
      const matches = (r) => {
        for (const [k, v] of state.filters) {
          if (k.includes('.')) {
            const [rel, field] = k.split('.')
            if (r[rel]?.[field] !== v) return false
            continue
          }
          if (r[k] !== v) return false
        }
        for (const [k, arr] of state.inFilters) {
          if (k.includes('.')) {
            const [rel, field] = k.split('.')
            if (!arr.includes(r[rel]?.[field])) return false
            continue
          }
          if (!arr.includes(r[k])) return false
        }
        for (const [k, v] of state.isFilters) {
          if (v === null && r[k] != null) return false
        }
        return true
      }

      if (state.op === 'insert' || state.op === 'upsert') {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload]
        db[state.table] = db[state.table] || []
        const out = items.map((item, idx) => {
          const existingIdx =
            state.op === 'upsert'
              ? db[state.table].findIndex((r) =>
                  state.table === 'inspections'
                    ? r.order_id === item.order_id
                    : r.id && r.id === item.id
                )
              : -1
          if (existingIdx >= 0) {
            db[state.table][existingIdx] = {
              ...db[state.table][existingIdx],
              ...item,
              updated_at: new Date().toISOString(),
            }
            return db[state.table][existingIdx]
          }
          const created = {
            id: item.id || `${state.table}-${Date.now()}-${idx}`,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...item,
          }
          db[state.table].push(created)
          return created
        })
        return { data: state.singleMode ? out[0] : out, error: null }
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
      if (state.singleMode === 'single') {
        return filtered[0] ? { data: filtered[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'Not found' } }
      }
      if (state.singleMode === 'maybeSingle') {
        return { data: filtered[0] || null, error: null }
      }
      return { data: filtered, error: null }
    }

    const builder = {
      select() { return builder },
      insert(payload) { state.op = 'insert'; state.payload = payload; return builder },
      upsert(payload) { state.op = 'upsert'; state.payload = payload; return builder },
      update(payload) { state.op = 'update'; state.payload = payload; return builder },
      delete() { state.op = 'delete'; return builder },
      eq(k, v) { state.filters.push([k, v]); return builder },
      in(k, arr) { state.inFilters.push([k, arr]); return builder },
      is(k, v) { state.isFilters.push([k, v]); return builder },
      order() { return builder },
      limit() { return builder },
      single() { state.singleMode = 'single'; return execute() },
      maybeSingle() { state.singleMode = 'maybeSingle'; return execute() },
      then(resolve, reject) { return execute().then(resolve, reject) },
    }
    return builder
  }

  return {
    removeSpy,
    from: (table) => makeBuilder(table),
    rpc: vi.fn(async (name) => {
      if (name === 'check_rate_limit') {
        return { data: [{ allowed: true, remaining: 39, reset_at: new Date(Date.now() + 60_000).toISOString() }], error: null }
      }
      return { data: null, error: { code: 'PGRST202', message: 'Function not found' } }
    }),
    storage: {
      from: () => ({
        createSignedUploadUrl: vi.fn(async (p) => ({ data: { signedUrl: `https://storage.example/${p}?token=tok`, token: 'tok' }, error: null })),
        createSignedUrl: vi.fn(async (p) => ({ data: { signedUrl: `https://signed.example/${p}?exp=120` }, error: null })),
        remove: removeSpy,
      }),
    },
  }
}

let activeMockClient = null

function resolveActor(req) {
  const auth = String(req.headers.authorization || '')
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
  if (auth === 'Bearer token-inspector1') {
    return {
      configured: true,
      user: { id: UUIDS.inspector1, email: 'insp1@sorel.in' },
      profile: { id: UUIDS.inspector1, full_name: 'Inspector One', user_type: 'employee', is_active: true },
      roles: ['inspection_agent'],
      permissions: ['inspections.view', 'inspections.edit'],
      cityAssignments: [], // Assigned directly to inspAssigned, no district assignment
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
    getActorFromRequest: vi.fn(async (req) => resolveActor(req)),
    requireEmployee: vi.fn(async (req, res) => {
      const actor = resolveActor(req)
      if (!actor.user) {
        actual.fail(res, 'Authentication required.', 401)
        return null
      }
      return actor
    }),
  }
})

const { default: handler } = await import('../api/[...route].js')

function callApi({ method = 'GET', url, headers = {}, body = undefined }) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      headersSent: false,
      setHeader() {},
      end(chunk) {
        this.headersSent = true
        resolve({ status: this.statusCode, body: chunk ? JSON.parse(String(chunk)) : null })
      },
    }
    handler({ method, url, headers: { host: 'localhost', ...headers }, body }, res)
  })
}

describe('Inspection Workflow Fixes & Regression Suite', () => {
  let db

  beforeEach(() => {
    db = {
      profiles: [
        {
          id: UUIDS.inspector1,
          full_name: 'Inspector One',
          email: 'insp1@sorel.in',
          user_type: 'employee',
          is_active: true,
          user_roles: [{ is_active: true, roles: { code: 'inspection_agent', name: 'Inspection Agent' } }],
        },
        {
          id: UUIDS.inspector2,
          full_name: 'Inactive Staff',
          email: 'inactive@sorel.in',
          user_type: 'employee',
          is_active: false,
          user_roles: [{ is_active: true, roles: { code: 'inspection_agent', name: 'Inspection Agent' } }],
        },
      ],
      orders: [
        {
          id: UUIDS.orderVisited,
          order_reference: 'SRL-WAIT-01',
          customer_id: 'cust-1',
          customer_name: 'Arun',
          customer_phone: '9876543210',
          brand_name_snapshot: 'Apple',
          model_name_snapshot: 'iPhone 15',
          estimated_price: 40000,
          status: 'VISITED',
          district_id: UUIDS.district1,
          city_id: UUIDS.city1,
          inspections: [],
        },
        {
          id: UUIDS.orderAssigned,
          order_reference: 'SRL-ASGN-02',
          customer_id: 'cust-2',
          customer_name: 'Priya',
          customer_phone: '9876543211',
          brand_name_snapshot: 'Samsung',
          model_name_snapshot: 'Galaxy S24',
          estimated_price: 50000,
          status: 'VISITED',
          district_id: UUIDS.district1,
          city_id: UUIDS.city1,
          inspections: [{ id: UUIDS.inspAssigned, status: 'IN_PROGRESS', inspector_id: UUIDS.inspector1 }],
        },
        {
          id: UUIDS.orderOther,
          order_reference: 'SRL-OTHR-03',
          customer_id: 'cust-3',
          customer_name: 'Karthik',
          customer_phone: '9876543212',
          brand_name_snapshot: 'OnePlus',
          model_name_snapshot: 'OnePlus 12',
          estimated_price: 35000,
          status: 'VISITED',
          district_id: UUIDS.district1,
          city_id: UUIDS.city1,
          inspections: [{ id: UUIDS.inspOther, status: 'IN_PROGRESS', inspector_id: UUIDS.inspector2 }],
        },
        {
          id: UUIDS.orderPrePickup,
          order_reference: 'SRL-PREP-04',
          customer_id: 'cust-4',
          customer_name: 'Divya',
          customer_phone: '9876543213',
          brand_name_snapshot: 'Google',
          model_name_snapshot: 'Pixel 8',
          estimated_price: 30000,
          status: 'VISIT_SCHEDULED',
          district_id: UUIDS.district1,
          city_id: UUIDS.city1,
          inspections: [],
        },
        {
          id: UUIDS.orderAccepted,
          order_reference: 'SRL-DONE-05',
          customer_id: 'cust-5',
          customer_name: 'Vikram',
          customer_phone: '9876543214',
          brand_name_snapshot: 'Apple',
          model_name_snapshot: 'iPhone 14',
          estimated_price: 32000,
          status: 'OFFER_ACCEPTED',
          district_id: UUIDS.district1,
          city_id: UUIDS.city1,
          inspections: [],
        },
      ],
      inspections: [
        {
          id: UUIDS.inspAssigned,
          order_id: UUIDS.orderAssigned,
          inspector_id: UUIDS.inspector1,
          status: 'IN_PROGRESS',
          imei_hash: 'should-never-leak',
          imei_last4: '1234',
          orders: { order_reference: 'SRL-ASGN-02', district_id: UUIDS.district1, city_id: UUIDS.city1 },
        },
        {
          id: UUIDS.inspOther,
          order_id: UUIDS.orderOther,
          inspector_id: UUIDS.inspector2,
          status: 'IN_PROGRESS',
          imei_hash: 'other-secret-hash',
          imei_last4: '5678',
          orders: { order_reference: 'SRL-OTHR-03', district_id: UUIDS.district1, city_id: UUIDS.city1 },
        },
      ],
      inspection_photos: [
        {
          id: UUIDS.photoAssigned,
          inspection_id: UUIDS.inspAssigned,
          order_id: UUIDS.orderAssigned,
          storage_bucket: 'inspection-evidence',
          storage_path: `orders/${UUIDS.orderAssigned}/front-1.jpg`,
          photo_type: 'front',
          orders: { district_id: UUIDS.district1, city_id: UUIDS.city1 },
          inspections: [{ inspector_id: UUIDS.inspector1 }],
        },
        {
          id: UUIDS.photoOther,
          inspection_id: UUIDS.inspOther,
          order_id: UUIDS.orderOther,
          storage_bucket: 'inspection-evidence',
          storage_path: `orders/${UUIDS.orderOther}/front-2.jpg`,
          photo_type: 'front',
          orders: { district_id: UUIDS.district1, city_id: UUIDS.city1 },
          inspections: [{ inspector_id: UUIDS.inspector2 }],
        },
      ],
      offers: [],
      order_status_history: [],
      user_city_assignments: [],
    }
    activeMockClient = createMockSupabase(db)
  })

  it('defines badge metadata for all inspection statuses and allows partial IN_PROGRESS drafts', () => {
    for (const s of INSPECTION_STATUSES) {
      expect(INSPECTION_STATUS_META[s]?.label).toBeTruthy()
    }
    expect(inspectionSaveSchema.safeParse({ status: 'IN_PROGRESS', displayCondition: '', bodyCondition: '', batteryHealthPct: null }).success).toBe(true)
    expect(inspectionSaveSchema.safeParse({ status: 'SUBMITTED', displayCondition: '', bodyCondition: '', batteryHealthPct: 90 }).success).toBe(false)
    expect(inspectionSaveSchema.safeParse({ status: 'SUBMITTED', displayCondition: 'Clean', bodyCondition: 'Clean', batteryHealthPct: 90 }).success).toBe(true)
  })

  it('returns VISITED bookings awaiting inspection in GET /api/admin/inspections and strips imei_hash', async () => {
    const res = await callApi({
      method: 'GET',
      url: '/api/admin/inspections',
      headers: { authorization: 'Bearer token-admin' },
    })
    expect(res.status).toBe(200)
    expect(res.body.data.pendingOrders.some((o) => o.id === UUIDS.orderVisited && o.stage === 'ready_for_inspection')).toBe(true)
    expect(res.body.data.pendingOrders.some((o) => o.id === UUIDS.orderPrePickup && o.stage === 'pre_pickup')).toBe(true)
    expect(res.body.data.counts.readyToInspect).toBeGreaterThanOrEqual(1)
    expect(res.body.data.inspectors).toHaveLength(1)
    for (const item of res.body.data.items) {
      expect(item.imei_hash).toBeUndefined()
      expect(item.imei_masked).toMatch(/\*{4}/)
    }
  })

  it('scopes inspection_agent strictly to their assigned inspection and blocks cross-order photo deletion & approval', async () => {
    // 1. Listing only returns their assigned inspection, never unassigned orders
    const listRes = await callApi({
      method: 'GET',
      url: '/api/admin/inspections',
      headers: { authorization: 'Bearer token-inspector1' },
    })
    expect(listRes.status).toBe(200)
    expect(listRes.body.data.items).toHaveLength(1)
    expect(listRes.body.data.items[0].order_id).toBe(UUIDS.orderAssigned)
    expect(listRes.body.data.pendingOrders).toHaveLength(0)

    // 2. Can save draft and submit their OWN assigned inspection
    const draftRes = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderAssigned}/inspection`,
      headers: { authorization: 'Bearer token-inspector1' },
      body: { status: 'IN_PROGRESS', displayCondition: '', bodyCondition: '', batteryHealthPct: null },
    })
    expect(draftRes.status).toBe(200)
    expect(draftRes.body.data.imei_hash).toBeUndefined()

    const submitRes = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderAssigned}/inspection`,
      headers: { authorization: 'Bearer token-inspector1' },
      body: { status: 'SUBMITTED', displayCondition: 'Flawless', bodyCondition: 'Clean', batteryHealthPct: 92 },
    })
    expect(submitRes.status).toBe(200)
    expect(db.orders.find((o) => o.id === UUIDS.orderAssigned).status).toBe('INSPECTION_COMPLETED')

    // 3. Cannot mark VERIFIED (missing inspections.approve)
    const verifyDenied = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderAssigned}/inspection`,
      headers: { authorization: 'Bearer token-inspector1' },
      body: { status: 'VERIFIED', displayCondition: 'Flawless', bodyCondition: 'Clean', batteryHealthPct: 92 },
    })
    expect(verifyDenied.status).toBe(403)

    // 4. Cannot access/upload/delete photos on another inspector's booking (IDOR check!)
    const otherDownload = await callApi({
      method: 'POST',
      url: '/api/admin/inspections/upload-url',
      headers: { authorization: 'Bearer token-inspector1' },
      body: { action: 'download', photoId: UUIDS.photoOther },
    })
    expect(otherDownload.status).toBe(403)

    const otherDelete = await callApi({
      method: 'DELETE',
      url: `/api/admin/orders/${UUIDS.orderOther}/inspection/photos?photoId=${UUIDS.photoOther}`,
      headers: { authorization: 'Bearer token-inspector1' },
    })
    expect(otherDelete.status).toBe(403)

    // 5. Can download signed URL for their own assigned photo (array relation normalized)
    const ownDownload = await callApi({
      method: 'POST',
      url: '/api/admin/inspections/upload-url',
      headers: { authorization: 'Bearer token-inspector1' },
      body: { action: 'download', photoId: UUIDS.photoAssigned },
    })
    expect(ownDownload.status).toBe(200)
  })

  it('aborts DB photo deletion when storage.remove() fails', async () => {
    activeMockClient = createMockSupabase(db, { storageRemoveError: { message: 'Storage unavailable' } })
    const delRes = await callApi({
      method: 'DELETE',
      url: `/api/admin/orders/${UUIDS.orderAssigned}/inspection/photos?photoId=${UUIDS.photoAssigned}`,
      headers: { authorization: 'Bearer token-admin' },
    })
    expect(delRes.status).toBe(500)
    expect(db.inspection_photos.some((p) => p.id === UUIDS.photoAssigned)).toBe(true)
  })

  it('blocks submitting inspection on pre-pickup orders, blocks editing terminal orders, rejects invalid IMEI, and prevents offer bypass', async () => {
    // Draft allowed on pre-pickup order without advancing status
    const draft = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderPrePickup}/inspection`,
      headers: { authorization: 'Bearer token-admin' },
      body: { status: 'IN_PROGRESS', displayCondition: '', bodyCondition: '', batteryHealthPct: null },
    })
    expect(draft.status).toBe(201)
    expect(db.orders.find((o) => o.id === UUIDS.orderPrePickup).status).toBe('VISIT_SCHEDULED')

    // Submit blocked on pre-pickup order
    const preSubmit = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderPrePickup}/inspection`,
      headers: { authorization: 'Bearer token-admin' },
      body: { status: 'SUBMITTED', displayCondition: 'OK', bodyCondition: 'OK', batteryHealthPct: 85 },
    })
    expect(preSubmit.status).toBe(409)

    // Edit blocked on OFFER_ACCEPTED order
    const locked = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderAccepted}/inspection`,
      headers: { authorization: 'Bearer token-admin' },
      body: { status: 'IN_PROGRESS', displayCondition: 'OK', bodyCondition: 'OK', batteryHealthPct: 85 },
    })
    expect(locked.status).toBe(409)

    // Invalid Luhn IMEI rejected
    const badImei = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderVisited}/inspection`,
      headers: { authorization: 'Bearer token-admin' },
      body: { status: 'SUBMITTED', displayCondition: 'OK', bodyCondition: 'OK', batteryHealthPct: 88, imei: '111111111111111' },
    })
    expect(badImei.status).toBe(400)

    // Offer cannot skip physical inspection
    const bypassOffer = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderVisited}/offer`,
      headers: { authorization: 'Bearer token-admin' },
      body: { offeredPrice: 30000 },
    })
    expect(bypassOffer.status).toBe(409)

    // Assigning inactive inspector rejected, active inspector succeeds
    const badAssign = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderVisited}/inspection/assign`,
      headers: { authorization: 'Bearer token-admin' },
      body: { inspectorId: UUIDS.inspector2 },
    })
    expect(badAssign.status).toBe(400)

    const goodAssign = await callApi({
      method: 'POST',
      url: `/api/admin/orders/${UUIDS.orderVisited}/inspection/assign`,
      headers: { authorization: 'Bearer token-admin' },
      body: { inspectorId: UUIDS.inspector1, notes: 'Check screen edge' },
    })
    expect(goodAssign.status).toBe(201)
    expect(goodAssign.body.data.status).toBe('PENDING')
  })

  it('prevents duplicate null-city district assignments and validates UUIDs in assign_city', async () => {
    const bad = await callApi({
      method: 'POST',
      url: '/api/admin/employees',
      headers: { authorization: 'Bearer token-admin' },
      body: { action: 'assign_city', userId: 'bad', districtId: UUIDS.district1 },
    })
    expect(bad.status).toBe(400)

    const first = await callApi({
      method: 'POST',
      url: '/api/admin/employees',
      headers: { authorization: 'Bearer token-admin' },
      body: { action: 'assign_city', userId: UUIDS.inspector1, districtId: UUIDS.district1 },
    })
    expect(first.status).toBe(201)

    const second = await callApi({
      method: 'POST',
      url: '/api/admin/employees',
      headers: { authorization: 'Bearer token-admin' },
      body: { action: 'assign_city', userId: UUIDS.inspector1, districtId: UUIDS.district1 },
    })
    expect(second.status).toBe(200)
    expect(db.user_city_assignments).toHaveLength(1)
  })

  it('uses Supabase uploadToSignedUrl SDK and gates pickups query on pickups.view in OrderDetailView', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/views/OrdersViews.jsx'), 'utf8')
    expect(src).toContain('.uploadToSignedUrl(')
    expect(src).not.toContain('fetch(signed.uploadUrl')
    expect(src).toContain("canViewPickups ? '/api/admin/pickups' : null")
  })
})
