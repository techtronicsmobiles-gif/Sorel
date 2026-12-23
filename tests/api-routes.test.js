import { describe, it, expect } from 'vitest'
import handler from '../api/[...route].js'

function invokeApi({ method = 'GET', url = '/api/health', headers = {}, body = undefined }) {
  return new Promise((resolve) => {
    const resHeaders = {}
    const res = {
      statusCode: 200,
      setHeader(k, v) {
        resHeaders[k.toLowerCase()] = v
      },
      end(chunk) {
        resolve({
          status: this.statusCode,
          headers: resHeaders,
          body: chunk ? JSON.parse(String(chunk)) : null,
        })
      },
    }
    const req = { method, url, headers: { host: 'localhost', ...headers }, body }
    handler(req, res)
  })
}

describe('SOREĽ Vercel Serverless API Security & Health', () => {
  it.each(['/', '/health'])('GET %s returns lightweight service metadata', async (url) => {
    const res = await invokeApi({ url })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ ok: true, service: 'SOREĽ API', status: 'operational', health: '/health', version: '1.0.0' })
    expect(['production', 'development', 'test']).toContain(res.body.environment)
  })

  it('GET /health/ready reports dependency readiness', async () => {
    const res = await invokeApi({ url: '/health/ready' })
    expect([200, 503]).toContain(res.status)
    expect(res.body.ok).toBe(res.status === 200)
  })

  it('unknown public API routes return JSON 404', async () => {
    const res = await invokeApi({ url: '/api/does-not-exist' })
    expect(res.status).toBe(404)
    expect(res.body.ok).toBe(false)
  })

  it('customer bookings reject unauthenticated requests', async () => {
    const res = await invokeApi({ url: '/api/bookings' })
    expect([401, 503]).toContain(res.status)
    expect(res.body.ok).toBe(false)
  })
  it('GET /api/health executes a real DB check and returns 200 (healthy) or 503 (unavailable)', async () => {
    const res = await invokeApi({ method: 'GET', url: '/api/health' })
    expect([200, 503]).toContain(res.status)
    if (res.status === 200) {
      expect(res.body.ok).toBe(true)
      expect(res.body.data.database).toBe('connected')
    } else {
      expect(res.body.ok).toBe(false)
      expect(res.body.details.status).toBe('unavailable')
    }
  })

  it('POST /api/webhooks/payments rejects unsigned or invalidly signed requests with 401', async () => {
    const res = await invokeApi({
      method: 'POST',
      url: '/api/webhooks/payments',
      headers: { 'x-sorel-signature': 'invalid-signature' },
      body: JSON.stringify({ event: 'payout.processed', payout_id: 'PO-FAKE' }),
    })
    expect(res.status).toBe(401)
    expect(res.body.ok).toBe(false)
  })

  it('GET /api/admin/orders blocks unauthenticated requests with 401 or 503', async () => {
    const res = await invokeApi({ method: 'GET', url: '/api/admin/orders' })
    expect([401, 503]).toContain(res.status)
    expect(res.body.ok).toBe(false)
  })

  it('POST /api/auth/otp/send never simulates OTP success without an SMS provider', async () => {
    const res = await invokeApi({
      method: 'POST',
      url: '/api/auth/otp/send',
      body: JSON.stringify({ phone: '9876543210' }),
    })
    expect(res.status).toBe(503)
    expect(res.body.ok).toBe(false)
  })
})
