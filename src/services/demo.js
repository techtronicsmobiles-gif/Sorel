const prefix = 'resale-demo-v1:'
export function read(key, fallback = null, store = localStorage) {
  const data = store.getItem(prefix + key)
  if (data == null) return fallback
  try {
    return JSON.parse(data)
  } catch {
    return fallback
  }
}
export function save(key, value, store = localStorage) {
  store.setItem(prefix + key, JSON.stringify(value))
}
export const stages = [
  'Request submitted',
  'Booking confirmed',
  'Pickup assigned',
  'Device collected',
  'Inspection',
  'Final offer',
  'Customer approval',
  'Payment processing',
  'Payment completed',
]
const orderKey = (id) => 'order:' + String(id).trim().toUpperCase()
export const getOrder = (id) => read(orderKey(id))
export function createBooking(id, details) {
  const existing = getOrder(id)
  if (existing) return existing
  const order = {
    ...details,
    id,
    stage: 1,
    createdAt: new Date().toISOString(),
  }
  save(orderKey(id), order)
  return order
}
export function getOrders(mobile) {
  return Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix + 'order:'))
    .map((key) => read(key.slice(prefix.length)))
    .filter((order) => order && (!mobile || order.contact.mobile === mobile))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
export function updateOrder(id, stage) {
  const order = getOrder(id)
  if (order) save(orderKey(id), { ...order, stage })
}
export const session = () => read('account', null, sessionStorage)
export function setSession(mobile) {
  if (!mobile) {
    Object.keys(sessionStorage)
      .filter(
        (key) =>
          key.startsWith(prefix + 'access:') ||
          key.startsWith(prefix + 'draft:'),
      )
      .forEach((key) => sessionStorage.removeItem(key))
  }
  save('account', mobile, sessionStorage)
}
export function localDay() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}
