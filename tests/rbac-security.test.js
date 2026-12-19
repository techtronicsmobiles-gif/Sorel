import crypto from 'crypto'
import { describe, it, expect } from 'vitest'
import { canAccessLocationScope, hasPermissionInSet, ROLE_CODES } from '@/lib/rbac'
import {
  isValidImei,
  maskImei,
  hashImei,
  verifyWebhookSignature,
  hashOtp,
  verifyOtpHash,
  checkRateLimit,
} from '@/lib/security'

describe('SOREĽ RBAC, City Scoping & Security Controls', () => {
  it('grants global scope to Super Admin & Operations Admin, and restricts City Manager to assigned districts', () => {
    expect(
      canAccessLocationScope({
        roles: [ROLE_CODES.OPERATIONS_ADMIN],
        cityAssignments: [],
        districtId: 'dist-kk',
      })
    ).toBe(true)

    expect(
      canAccessLocationScope({
        roles: [ROLE_CODES.CITY_MANAGER],
        cityAssignments: [{ district_id: 'dist-kk', city_id: null }],
        districtId: 'dist-kk',
      })
    ).toBe(true)

    expect(
      canAccessLocationScope({
        roles: [ROLE_CODES.CITY_MANAGER],
        cityAssignments: [{ district_id: 'dist-kk', city_id: null }],
        districtId: 'dist-tnv',
      })
    ).toBe(false)
  })

  it('enforces permission checks accurately across roles', () => {
    expect(hasPermissionInSet([ROLE_CODES.SUPER_ADMIN], [], 'roles.manage')).toBe(true)
    expect(hasPermissionInSet([ROLE_CODES.READONLY_ANALYST], ['orders.view'], 'orders.edit')).toBe(false)
    expect(hasPermissionInSet([ROLE_CODES.FINANCE_ADMIN], ['payments.approve'], 'payments.approve')).toBe(true)
  })

  it('validates IMEI Luhn checksum, hashes deterministically, and masks digits', () => {
    const validImei = '490154203237518'
    expect(isValidImei(validImei)).toBe(true)
    expect(isValidImei('490154203237519')).toBe(false)
    expect(maskImei(validImei)).toBe('***********7518')
    expect(hashImei(validImei)).toHaveLength(64)
  })

  it('verifies HMAC-SHA256 payment webhook signatures securely', () => {
    const secret = 'test-webhook-secret-123'
    const payload = JSON.stringify({ event: 'payout.processed', payout_id: 'PO-1' })
    const validSig = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex')

    expect(verifyWebhookSignature(payload, validSig, secret)).toBe(true)
    expect(verifyWebhookSignature(payload, 'tampered-sig', secret)).toBe(false)
    expect(verifyWebhookSignature(payload, '', secret)).toBe(false)
  })

  it('verifies OTP hashes and enforces rate limits', () => {
    const hash = hashOtp('9876543210', '482910')
    expect(verifyOtpHash('9876543210', '482910', hash)).toBe(true)
    expect(verifyOtpHash('9876543210', '000000', hash)).toBe(false)

    const id = `test-rl-${Date.now()}`
    expect(checkRateLimit(id, { limit: 2, windowMs: 10000 }).allowed).toBe(true)
    expect(checkRateLimit(id, { limit: 2, windowMs: 10000 }).allowed).toBe(true)
    expect(checkRateLimit(id, { limit: 2, windowMs: 10000 }).allowed).toBe(false)
  })
})
