import { describe, it, expect } from 'vitest'
import { validateTransition, canTransition } from '@/lib/order-state-machine'

describe('SOREĽ Order Lifecycle State Machine', () => {
  it('allows valid sequential transitions from REQUESTED through COMPLETED', () => {
    const chain = [
      'REQUESTED',
      'CONFIRMED',
      'PICKUP_ASSIGNED',
      'PICKUP_SCHEDULED',
      'PICKED_UP',
      'INSPECTION_PENDING',
      'INSPECTION_COMPLETED',
      'OFFER_PENDING',
      'OFFER_ACCEPTED',
      'PAYMENT_PENDING',
      'PAYMENT_PROCESSING',
      'PAID',
      'COMPLETED',
    ]
    for (let i = 0; i < chain.length - 1; i++) {
      expect(canTransition(chain[i], chain[i + 1])).toBe(true)
    }
  })

  it('rejects arbitrary illegal status jumps (e.g. REQUESTED -> PAID)', () => {
    const res = validateTransition({
      fromStatus: 'REQUESTED',
      toStatus: 'PAID',
      actorPermissions: ['*'],
    })
    expect(res.valid).toBe(false)
  })

  it('requires a reason for CANCELLED, PICKUP_FAILED, OFFER_REJECTED, DISPUTED', () => {
    const res = validateTransition({
      fromStatus: 'OFFER_PENDING',
      toStatus: 'OFFER_REJECTED',
      isCustomerOwner: true,
      reason: '',
    })
    expect(res.valid).toBe(false)
    expect(res.error).toMatch(/reason/i)
  })

  it('blocks customers from cancelling after device is PICKED_UP', () => {
    const res = validateTransition({
      fromStatus: 'OFFER_PENDING',
      toStatus: 'CANCELLED',
      isCustomerOwner: true,
      reason: 'Changed mind',
    })
    expect(res.valid).toBe(false)
  })

  it('blocks read-only analyst from mutating order status', () => {
    const res = validateTransition({
      fromStatus: 'REQUESTED',
      toStatus: 'CONFIRMED',
      actorPermissions: ['orders.view', 'dashboard.view'],
    })
    expect(res.valid).toBe(false)
  })

  it('allows operations admin with orders.edit to confirm a requested order', () => {
    const res = validateTransition({
      fromStatus: 'REQUESTED',
      toStatus: 'CONFIRMED',
      actorPermissions: ['orders.edit'],
    })
    expect(res.valid).toBe(true)
  })
})
