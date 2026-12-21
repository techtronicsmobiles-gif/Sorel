/**
 * Lightweight browser draft storage & status timeline helpers.
 * All authoritative bookings, authentication, offers, and status updates live in
 * Supabase PostgreSQL via src/services/api.js and src/services/auth.js.
 */

const prefix = 'resale-draft-v2:'

export function read(key, fallback = null, store = sessionStorage) {
  try {
    const data = store.getItem(prefix + key)
    if (data == null) return fallback
    return JSON.parse(data)
  } catch {
    return fallback
  }
}

export function save(key, value, store = sessionStorage) {
  try {
    store.setItem(prefix + key, JSON.stringify(value))
  } catch {
    // Storage quota or private browsing fallback
  }
}

export const stages = [
  'Request submitted',
  'Booking confirmed',
  'Pickup scheduled',
  'Device collected',
  'Inspection completed',
  'Final offer sent',
  'Offer accepted',
  'Payment pending',
  'Purchase completed',
]

export const STATUS_TO_STAGE = {
  NEW_BOOKING: 0,
  REQUESTED: 0,
  VISIT_PENDING: 1,
  CONFIRMED: 1,
  VISIT_SCHEDULED: 2,
  PICKUP_ASSIGNED: 2,
  PICKUP_SCHEDULED: 2,
  VISITED: 3,
  PICKED_UP: 3,
  INSPECTION_PENDING: 3,
  INSPECTION_COMPLETED: 4,
  OFFER_SENT: 5,
  OFFER_PENDING: 5,
  OFFER_ACCEPTED: 6,
  PAYMENT_PENDING: 7,
  PAYMENT_PROCESSING: 7,
  PAYMENT_COMPLETED: 8,
  PAID: 8,
  PURCHASE_COMPLETED: 8,
  COMPLETED: 8,
  CANCELLED: -1,
  OFFER_REJECTED: -2,
}

export function statusToStage(status) {
  return STATUS_TO_STAGE[status] ?? 0
}

export function localDay() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}
