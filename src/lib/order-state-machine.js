/**
 * SOREĽ Order & Pickup Lifecycle State Machines
 *
 * Explicit workflow for direct smartphone buyback:
 *   NEW_BOOKING -> VISIT_PENDING -> VISIT_SCHEDULED -> VISITED
 *     -> INSPECTION_COMPLETED -> OFFER_SENT
 *     -> OFFER_ACCEPTED -> PAYMENT_PENDING -> PAYMENT_COMPLETED -> PURCHASE_COMPLETED
 *     -> OFFER_REJECTED (or CANCELLED before purchase)
 *
 * Every transition is validated on the server and recorded in order_status_history / pickup_events.
 */

export const ORDER_STATUSES = [
  'NEW_BOOKING',
  'VISIT_PENDING',
  'VISIT_SCHEDULED',
  'VISITED',
  'INSPECTION_COMPLETED',
  'OFFER_SENT',
  'OFFER_ACCEPTED',
  'OFFER_REJECTED',
  'PAYMENT_PENDING',
  'PAYMENT_COMPLETED',
  'PURCHASE_COMPLETED',
  'CANCELLED',
]

export const ALLOWED_TRANSITIONS = {
  NEW_BOOKING: ['VISIT_PENDING', 'VISIT_SCHEDULED', 'CANCELLED'],
  VISIT_PENDING: ['VISIT_SCHEDULED', 'VISITED', 'CANCELLED'],
  VISIT_SCHEDULED: ['VISITED', 'VISIT_PENDING', 'CANCELLED'],
  VISITED: ['INSPECTION_COMPLETED', 'CANCELLED'],
  INSPECTION_COMPLETED: ['OFFER_SENT', 'CANCELLED'],
  OFFER_SENT: ['OFFER_ACCEPTED', 'OFFER_REJECTED', 'CANCELLED'],
  OFFER_ACCEPTED: ['PAYMENT_PENDING', 'CANCELLED'],
  OFFER_REJECTED: ['OFFER_SENT', 'CANCELLED'], // Admin may send a revised offer or cancel/return
  PAYMENT_PENDING: ['PAYMENT_COMPLETED', 'CANCELLED'],
  PAYMENT_COMPLETED: ['PURCHASE_COMPLETED'],
  PURCHASE_COMPLETED: [],
  CANCELLED: [],
}

export const REASON_REQUIRED_STATUSES = new Set([
  'CANCELLED',
  'OFFER_REJECTED',
])

export const CUSTOMER_CANCELLABLE_STATUSES = new Set([
  'NEW_BOOKING',
  'VISIT_PENDING',
  'VISIT_SCHEDULED',
])

export const CUSTOMER_RESCHEDULABLE_STATUSES = new Set([
  'NEW_BOOKING',
  'VISIT_PENDING',
  'VISIT_SCHEDULED',
])

export const CUSTOMER_ALLOWED_TARGET_STATUSES = new Set([
  'OFFER_ACCEPTED',
  'OFFER_REJECTED',
  'CANCELLED',
])

export function canTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus]
  if (!allowed) return false
  return allowed.includes(toStatus)
}

export function validateTransition({
  fromStatus,
  toStatus,
  isAdmin = false,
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

  const adminAllowed =
    isAdmin ||
    actorPermissions.includes('*') ||
    actorPermissions.includes('orders.edit') ||
    actorPermissions.includes('orders.approve')

  if (adminAllowed) {
    return { valid: true }
  }

  if (isCustomerOwner && CUSTOMER_ALLOWED_TARGET_STATUSES.has(toStatus)) {
    if (toStatus === 'CANCELLED' && !CUSTOMER_CANCELLABLE_STATUSES.has(fromStatus)) {
      return {
        valid: false,
        error: 'Customers cannot cancel a booking after the visit has occurred.',
      }
    }
    return { valid: true }
  }

  return {
    valid: false,
    error: `You are not authorized to move an order to ${toStatus}.`,
  }
}

export const ORDER_STATUS_META = {
  NEW_BOOKING: { label: 'New Booking', tone: 'info' },
  VISIT_PENDING: { label: 'Visit Pending', tone: 'warning' },
  VISIT_SCHEDULED: { label: 'Visit Scheduled', tone: 'info' },
  VISITED: { label: 'Device Collected', tone: 'info' },
  INSPECTION_COMPLETED: { label: 'Inspection Completed', tone: 'info' },
  OFFER_SENT: { label: 'Final Offer Sent', tone: 'warning' },
  OFFER_ACCEPTED: { label: 'Offer Accepted', tone: 'success' },
  OFFER_REJECTED: { label: 'Offer Rejected', tone: 'danger' },
  PAYMENT_PENDING: { label: 'Payment Pending', tone: 'warning' },
  PAYMENT_COMPLETED: { label: 'Payment Completed', tone: 'success' },
  PURCHASE_COMPLETED: { label: 'Purchase Completed', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  // Legacy / auxiliary status labels for display compatibility
  REQUESTED: { label: 'Requested', tone: 'info' },
  CONFIRMED: { label: 'Confirmed', tone: 'info' },
  PICKUP_ASSIGNED: { label: 'Pickup Assigned', tone: 'info' },
  PICKUP_SCHEDULED: { label: 'Pickup Scheduled', tone: 'info' },
  PICKUP_FAILED: { label: 'Pickup Failed', tone: 'danger' },
  PICKED_UP: { label: 'Picked Up', tone: 'info' },
  INSPECTION_PENDING: { label: 'Inspection Pending', tone: 'warning' },
  OFFER_PENDING: { label: 'Offer Pending', tone: 'warning' },
  PAYMENT_PROCESSING: { label: 'Payment Processing', tone: 'warning' },
  PAID: { label: 'Paid', tone: 'success' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  RETURN_SCHEDULED: { label: 'Return Scheduled', tone: 'warning' },
  RETURNED: { label: 'Returned', tone: 'neutral' },
}

// ----------------------------------------------------------------------------
// Pickup Assignment State Machine (Matches pickup_status_enum in 0001)
// ----------------------------------------------------------------------------
export const PICKUP_STATUSES = [
  'ASSIGNED',
  'SCHEDULED',
  'EN_ROUTE',
  'ARRIVED',
  'PICKED_UP',
  'FAILED',
  'RESCHEDULED',
  'CANCELLED',
]

export const PICKUP_ALLOWED_TRANSITIONS = {
  ASSIGNED: ['SCHEDULED', 'EN_ROUTE', 'RESCHEDULED', 'CANCELLED'],
  SCHEDULED: ['EN_ROUTE', 'ARRIVED', 'PICKED_UP', 'FAILED', 'RESCHEDULED', 'CANCELLED'],
  EN_ROUTE: ['ARRIVED', 'PICKED_UP', 'FAILED', 'RESCHEDULED', 'CANCELLED'],
  ARRIVED: ['PICKED_UP', 'FAILED', 'RESCHEDULED', 'CANCELLED'],
  FAILED: ['RESCHEDULED', 'SCHEDULED', 'CANCELLED'],
  RESCHEDULED: ['SCHEDULED', 'EN_ROUTE', 'ARRIVED', 'PICKED_UP', 'FAILED', 'CANCELLED'],
  PICKED_UP: [],
  CANCELLED: [],
}

export const PICKUP_REASON_REQUIRED_STATUSES = new Set(['FAILED', 'CANCELLED'])

export const PICKUP_STATUS_META = {
  ASSIGNED: { label: 'Assigned', tone: 'info' },
  SCHEDULED: { label: 'Scheduled', tone: 'info' },
  EN_ROUTE: { label: 'Agent En Route', tone: 'warning' },
  ARRIVED: { label: 'Agent Arrived', tone: 'warning' },
  PICKED_UP: { label: 'Collected', tone: 'success' },
  FAILED: { label: 'Attempt Failed', tone: 'danger' },
  RESCHEDULED: { label: 'Rescheduled', tone: 'warning' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
}

export function validatePickupTransition({ fromStatus, toStatus, reason = '' }) {
  if (!PICKUP_STATUSES.includes(fromStatus) || !PICKUP_STATUSES.includes(toStatus)) {
    return { valid: false, error: 'Invalid pickup status value.' }
  }
  if (fromStatus === toStatus) {
    return { valid: true }
  }
  const allowed = PICKUP_ALLOWED_TRANSITIONS[fromStatus] || []
  if (!allowed.includes(toStatus)) {
    return {
      valid: false,
      error: `Pickup transition from ${fromStatus} to ${toStatus} is not permitted.`,
    }
  }
  if (PICKUP_REASON_REQUIRED_STATUSES.has(toStatus) && (!reason || reason.trim().length < 3)) {
    return {
      valid: false,
      error: `A reason of at least 3 characters is required when marking pickup as ${toStatus}.`,
    }
  }
  return { valid: true }
}

// ----------------------------------------------------------------------------
// Inspection Status Metadata (Matches inspection_status_enum in 0001)
// ----------------------------------------------------------------------------
export const INSPECTION_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'SUBMITTED',
  'VERIFIED',
  'REJECTED',
]

export const INSPECTION_STATUS_META = {
  PENDING: { label: 'Pending Assignment', tone: 'warning' },
  IN_PROGRESS: { label: 'Draft / In Progress', tone: 'info' },
  SUBMITTED: { label: 'Submitted', tone: 'info' },
  VERIFIED: { label: 'Verified', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
}

export const INSPECTION_READY_ORDER_STATUSES = new Set([
  'VISITED',
  'PICKED_UP',
  'INSPECTION_PENDING',
])

export const INSPECTION_PRE_PICKUP_ORDER_STATUSES = new Set([
  'NEW_BOOKING',
  'VISIT_PENDING',
  'VISIT_SCHEDULED',
  'REQUESTED',
  'CONFIRMED',
  'PICKUP_ASSIGNED',
  'PICKUP_SCHEDULED',
])

export const INSPECTION_BLOCKED_ORDER_STATUSES = new Set([
  'OFFER_ACCEPTED',
  'PAYMENT_PENDING',
  'PAYMENT_PROCESSING',
  'PAYMENT_COMPLETED',
  'PAID',
  'PURCHASE_COMPLETED',
  'COMPLETED',
  'CANCELLED',
])

export const OFFER_ELIGIBLE_ORDER_STATUSES = new Set([
  'INSPECTION_COMPLETED',
  'OFFER_SENT',
  'OFFER_REJECTED',
])
