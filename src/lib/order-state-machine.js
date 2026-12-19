/**
 * SOREĽ Explicit Order Lifecycle State Machine
 *
 * Every order transition must be validated on the server through this module,
 * authorized against the actor's role/permissions, and recorded in order_status_history.
 */

export const ORDER_STATUSES = [
  'REQUESTED',
  'CONFIRMED',
  'PICKUP_ASSIGNED',
  'PICKUP_SCHEDULED',
  'PICKUP_FAILED',
  'PICKED_UP',
  'INSPECTION_PENDING',
  'INSPECTION_COMPLETED',
  'OFFER_PENDING',
  'OFFER_ACCEPTED',
  'OFFER_REJECTED',
  'PAYMENT_PENDING',
  'PAYMENT_PROCESSING',
  'PAID',
  'COMPLETED',
  'CANCELLED',
  'RETURN_SCHEDULED',
  'RETURNED',
  'DISPUTED',
]

export const ALLOWED_TRANSITIONS = {
  REQUESTED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PICKUP_ASSIGNED', 'CANCELLED'],
  PICKUP_ASSIGNED: ['PICKUP_SCHEDULED', 'PICKUP_FAILED', 'CANCELLED'],
  PICKUP_SCHEDULED: ['PICKED_UP', 'PICKUP_FAILED', 'CANCELLED'],
  PICKUP_FAILED: ['PICKUP_ASSIGNED', 'PICKUP_SCHEDULED', 'CANCELLED'],
  PICKED_UP: ['INSPECTION_PENDING', 'RETURN_SCHEDULED'],
  INSPECTION_PENDING: ['INSPECTION_COMPLETED', 'DISPUTED'],
  INSPECTION_COMPLETED: ['OFFER_PENDING', 'DISPUTED'],
  OFFER_PENDING: ['OFFER_ACCEPTED', 'OFFER_REJECTED', 'CANCELLED'],
  OFFER_ACCEPTED: ['PAYMENT_PENDING', 'DISPUTED'],
  OFFER_REJECTED: ['RETURN_SCHEDULED', 'CANCELLED'],
  PAYMENT_PENDING: ['PAYMENT_PROCESSING', 'DISPUTED'],
  PAYMENT_PROCESSING: ['PAID', 'PAYMENT_PENDING', 'DISPUTED'],
  PAID: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  RETURN_SCHEDULED: ['RETURNED'],
  RETURNED: [],
  DISPUTED: ['INSPECTION_PENDING', 'OFFER_PENDING', 'PAYMENT_PENDING', 'RETURN_SCHEDULED', 'CANCELLED'],
}

export const REASON_REQUIRED_STATUSES = new Set([
  'CANCELLED',
  'PICKUP_FAILED',
  'OFFER_REJECTED',
  'DISPUTED',
])

export const TRANSITION_PERMISSIONS = {
  CONFIRMED: ['orders.edit', 'orders.approve'],
  PICKUP_ASSIGNED: ['pickups.create', 'orders.edit'],
  PICKUP_SCHEDULED: ['pickups.edit', 'orders.edit'],
  PICKUP_FAILED: ['pickups.edit', 'orders.edit'],
  PICKED_UP: ['pickups.edit', 'orders.edit'],
  INSPECTION_PENDING: ['inspections.create', 'pickups.edit', 'orders.edit'],
  INSPECTION_COMPLETED: ['inspections.edit', 'inspections.approve'],
  OFFER_PENDING: ['inspections.edit', 'inspections.approve', 'orders.approve'],
  OFFER_ACCEPTED: ['customer.self', 'orders.approve'],
  OFFER_REJECTED: ['customer.self', 'orders.approve'],
  PAYMENT_PENDING: ['payments.create', 'orders.approve', 'customer.self'],
  PAYMENT_PROCESSING: ['payments.create', 'payments.approve'],
  PAID: ['payments.approve'],
  COMPLETED: ['payments.approve', 'inventory.edit', 'orders.approve'],
  CANCELLED: ['customer.self', 'orders.edit', 'orders.approve'],
  RETURN_SCHEDULED: ['pickups.create', 'orders.edit'],
  RETURNED: ['pickups.edit', 'orders.edit'],
  DISPUTED: ['orders.edit', 'support.edit'],
}

export function canTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus]
  if (!allowed) return false
  return allowed.includes(toStatus)
}

export function validateTransition({
  fromStatus,
  toStatus,
  actorPermissions = [],
  isCustomerOwner = false,
  reason = '',
}) {
  if (!ORDER_STATUSES.includes(fromStatus) || !ORDER_STATUSES.includes(toStatus)) {
    return { valid: false, error: 'Invalid order status value.' }
  }

  if (!canTransition(fromStatus, toStatus)) {
    return {
      valid: false,
      error: `Transition from ${fromStatus} to ${toStatus} is not permitted.`,
    }
  }

  if (REASON_REQUIRED_STATUSES.has(toStatus) && (!reason || reason.trim().length < 3)) {
    return {
      valid: false,
      error: `A reason of at least 3 characters is required when transitioning to ${toStatus}.`,
    }
  }

  const requiredPerms = TRANSITION_PERMISSIONS[toStatus] || []
  const isSuperAdmin = actorPermissions.includes('*')
  const hasStaffPerm = requiredPerms.some((p) => actorPermissions.includes(p))
  const customerAllowed = isCustomerOwner && requiredPerms.includes('customer.self')

  // Customers may only cancel before device is picked up, or accept/reject a pending offer
  if (customerAllowed && toStatus === 'CANCELLED') {
    const customerCancellable = ['REQUESTED', 'CONFIRMED', 'PICKUP_ASSIGNED', 'PICKUP_SCHEDULED', 'PICKUP_FAILED']
    if (!customerCancellable.includes(fromStatus)) {
      return {
        valid: false,
        error: 'Customers cannot cancel an order after the device has been picked up.',
      }
    }
  }

  if (!isSuperAdmin && !hasStaffPerm && !customerAllowed) {
    return {
      valid: false,
      error: `You are not authorized to move an order to ${toStatus}.`,
    }
  }

  return { valid: true }
}

export const ORDER_STATUS_META = {
  REQUESTED: { label: 'Requested', tone: 'info' },
  CONFIRMED: { label: 'Confirmed', tone: 'info' },
  PICKUP_ASSIGNED: { label: 'Pickup Assigned', tone: 'info' },
  PICKUP_SCHEDULED: { label: 'Pickup Scheduled', tone: 'info' },
  PICKUP_FAILED: { label: 'Pickup Failed', tone: 'warning' },
  PICKED_UP: { label: 'Picked Up', tone: 'info' },
  INSPECTION_PENDING: { label: 'Inspection Pending', tone: 'warning' },
  INSPECTION_COMPLETED: { label: 'Inspection Completed', tone: 'info' },
  OFFER_PENDING: { label: 'Offer Pending', tone: 'warning' },
  OFFER_ACCEPTED: { label: 'Offer Accepted', tone: 'success' },
  OFFER_REJECTED: { label: 'Offer Rejected', tone: 'danger' },
  PAYMENT_PENDING: { label: 'Payment Pending', tone: 'warning' },
  PAYMENT_PROCESSING: { label: 'Payment Processing', tone: 'info' },
  PAID: { label: 'Paid', tone: 'success' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  RETURN_SCHEDULED: { label: 'Return Scheduled', tone: 'warning' },
  RETURNED: { label: 'Returned', tone: 'neutral' },
  DISPUTED: { label: 'Disputed', tone: 'danger' },
}
