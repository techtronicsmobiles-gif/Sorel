import { describe, it, expect } from 'vitest'
import { validateTransition, canTransition } from '@/lib/order-state-machine'

describe('SOREĽ Simple Order Lifecycle State Machine', () => {
  it('allows the complete sequential workflow from NEW_BOOKING to PURCHASE_COMPLETED', () => {
    const chain = [
      'NEW_BOOKING',
      'VISIT_PENDING',
      'VISIT_SCHEDULED',
      'VISITED',
      'INSPECTION_COMPLETED',
      'OFFER_SENT',
      'OFFER_ACCEPTED',
      'PAYMENT_PENDING',
      'PAYMENT_COMPLETED',
      'PURCHASE_COMPLETED',
    ]
    for (let i = 0; i < chain.length - 1; i++) {
      expect(canTransition(chain[i], chain[i + 1])).toBe(true)
    }
  })

  it('allows admin to revise offer after OFFER_REJECTED by moving back to OFFER_SENT', () => {
    expect(canTransition('OFFER_REJECTED', 'OFFER_SENT')).toBe(true)
    const res = validateTransition({
      fromStatus: 'OFFER_REJECTED',
      toStatus: 'OFFER_SENT',
      isAdmin: true,
    })
    expect(res.valid).toBe(true)
  })

  it('blocks illegal jumps (e.g. NEW_BOOKING -> PURCHASE_COMPLETED or OFFER_SENT -> PAYMENT_COMPLETED)', () => {
    expect(
      validateTransition({ fromStatus: 'NEW_BOOKING', toStatus: 'PURCHASE_COMPLETED', isAdmin: true }).valid
    ).toBe(false)
    expect(
      validateTransition({ fromStatus: 'OFFER_SENT', toStatus: 'PAYMENT_COMPLETED', isAdmin: true }).valid
    ).toBe(false)
  })

  it('requires a reason for CANCELLED and OFFER_REJECTED', () => {
    expect(
      validateTransition({ fromStatus: 'OFFER_SENT', toStatus: 'OFFER_REJECTED', isCustomerOwner: true, reason: '' }).valid
    ).toBe(false)
    expect(
      validateTransition({ fromStatus: 'NEW_BOOKING', toStatus: 'CANCELLED', isAdmin: true, reason: '' }).valid
    ).toBe(false)
  })

  it('allows customer to accept or reject OFFER_SENT but never change operational or payment status', () => {
    expect(
      validateTransition({ fromStatus: 'OFFER_SENT', toStatus: 'OFFER_ACCEPTED', isCustomerOwner: true }).valid
    ).toBe(true)
    expect(
      validateTransition({ fromStatus: 'OFFER_SENT', toStatus: 'OFFER_REJECTED', isCustomerOwner: true, reason: 'Too low' }).valid
    ).toBe(true)
    expect(
      validateTransition({ fromStatus: 'NEW_BOOKING', toStatus: 'VISIT_SCHEDULED', isCustomerOwner: true }).valid
    ).toBe(false)
    expect(
      validateTransition({ fromStatus: 'PAYMENT_PENDING', toStatus: 'PAYMENT_COMPLETED', isCustomerOwner: true }).valid
    ).toBe(false)
  })

  it('blocks customer from cancelling after device has been VISITED', () => {
    expect(
      validateTransition({ fromStatus: 'VISITED', toStatus: 'CANCELLED', isCustomerOwner: true, reason: 'Changed mind' }).valid
    ).toBe(false)
  })
})
