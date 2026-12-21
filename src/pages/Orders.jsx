import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  BadgeCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  PackageSearch,
  RefreshCw,
  ShieldCheck,
  Truck,
  XCircle,
} from 'lucide-react'
import { motion } from 'framer-motion'
import { DeviceImage, EmptyState } from '../components/UI'
import { useCatalogue } from '../services/catalogue'
import { localDay, stages, statusToStage } from '../services/demo'
import { useAuth } from '../services/auth'
import { apiRequest } from '../services/api'
import { fetchServiceableLocations } from '../services/locations'
import { money } from '../services/valuation'
import {
  CUSTOMER_CANCELLABLE_STATUSES,
  CUSTOMER_RESCHEDULABLE_STATUSES,
  ORDER_STATUS_META,
  PICKUP_STATUS_META,
} from '../lib/order-state-machine'
import { brandName } from '../brand'

export function OrderTimeline({ stage, status }) {
  if (stage < 0) {
    return (
      <div className="notice">
        {status === 'OFFER_REJECTED'
          ? 'Final offer rejected · Our team can send a revised offer or coordinate return/cancellation.'
          : 'Booking cancelled · This request is closed.'}
      </div>
    )
  }
  return (
    <ol className="timeline">
      {stages.map((label, i) => (
        <li
          key={label}
          className={i <= stage ? 'done' : ''}
          aria-current={i === stage ? 'step' : undefined}
        >
          <span>{i < stage && <Check size={12} />}</span>
          <div>
            {label}
            {i === stage && (
              <small>
                {ORDER_STATUS_META[status]?.label || 'Current status'}
              </small>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

export default function Orders({ confirmation = false }) {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const auth = useAuth()
  const { models } = useCatalogue()

  const lookupRef = confirmation ? id || '' : params.get('order') || ''
  const [refInput, setRefInput] = useState(lookupRef)
  const [phoneLast4, setPhoneLast4] = useState(params.get('last4') || '')
  const [order, setOrder] = useState(null)
  const [publicOrder, setPublicOrder] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Offer response state
  const [offerActionLoading, setOfferActionLoading] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState('')

  // Cancel & reschedule states
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [reschedOpen, setReschedOpen] = useState(false)
  const [reschedDate, setReschedDate] = useState(localDay())
  const [reschedSlotId, setReschedSlotId] = useState('')
  const [reschedSlots, setReschedSlots] = useState([])
  const [actionBusy, setActionBusy] = useState(false)

  const loadAuthenticatedOrder = useCallback(async (identifier) => {
    if (!identifier) return
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest(`/api/orders/${encodeURIComponent(identifier)}`)
      setOrder(data)
      setPublicOrder(null)
    } catch (err) {
      setOrder(null)
      setError(err?.message || 'Unable to load booking details.')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadPublicOrder = useCallback(async (reference, last4) => {
    if (!reference || !/^\d{4}$/.test(last4)) return
    setLoading(true)
    setError('')
    try {
      const data = await apiRequest(
        `/api/orders/track?reference=${encodeURIComponent(reference)}&phoneLast4=${encodeURIComponent(last4)}`,
        { auth: false }
      )
      setPublicOrder(data)
      setOrder(null)
    } catch (err) {
      setPublicOrder(null)
      setError(err?.message || 'Order not found. Check your reference and last 4 mobile digits.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (auth.loading) return
    let active = true
    if (lookupRef && auth.user) {
      apiRequest(`/api/orders/${encodeURIComponent(lookupRef)}`)
        .then((data) => {
          if (!active) return
          setOrder(data)
          setPublicOrder(null)
          setError('')
        })
        .catch((err) => {
          if (!active) return
          setOrder(null)
          setError(err?.message || 'Unable to load booking details.')
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    } else if (!confirmation && lookupRef && /^\d{4}$/.test(phoneLast4)) {
      apiRequest(
        `/api/orders/track?reference=${encodeURIComponent(lookupRef)}&phoneLast4=${encodeURIComponent(phoneLast4)}`,
        { auth: false }
      )
        .then((data) => {
          if (!active) return
          setPublicOrder(data)
          setOrder(null)
          setError('')
        })
        .catch((err) => {
          if (!active) return
          setPublicOrder(null)
          setError(err?.message || 'Order not found. Check your reference and last 4 mobile digits.')
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }
    return () => {
      active = false
    }
  }, [auth.loading, auth.user, lookupRef, phoneLast4, confirmation])

  useEffect(() => {
    if (!reschedOpen || !order) return
    let active = true
    fetchServiceableLocations({ date: reschedDate, cityId: order.city_id })
      .then((res) => {
        if (active) setReschedSlots(res?.slots || [])
      })
      .catch(() => {
        if (active) setReschedSlots([])
      })
    return () => {
      active = false
    }
  }, [reschedOpen, reschedDate, order])

  async function handleLookupSubmit(e) {
    e.preventDefault()
    const cleanedRef = refInput.trim().toUpperCase()
    if (!cleanedRef) return
    setError('')
    setNotice('')
    if (auth.user) {
      setParams({ order: cleanedRef })
      await loadAuthenticatedOrder(cleanedRef)
    } else {
      const cleanedLast4 = phoneLast4.replace(/\D/g, '').slice(0, 4)
      if (cleanedLast4.length !== 4) {
        setError('Enter the last 4 digits of the booking mobile number, or sign in to view full details.')
        return
      }
      setParams({ order: cleanedRef, last4: cleanedLast4 })
      await loadPublicOrder(cleanedRef, cleanedLast4)
    }
  }

  async function submitOfferDecision(decision) {
    if (!order || offerActionLoading) return
    const activeOffer = (order.offers || []).find((o) => o.status === 'SENT')
    if (decision === 'REJECT' && rejectReason.trim().length < 3) {
      setError('Please enter a brief reason for rejecting the final offer.')
      return
    }
    setOfferActionLoading(true)
    setError('')
    setNotice('')
    try {
      await apiRequest(`/api/orders/${order.id}/offer-response`, {
        method: 'POST',
        body: {
          decision,
          offerId: activeOffer?.id,
          reason: decision === 'REJECT' ? rejectReason.trim() : 'Customer accepted final offer',
        },
      })
      setRejectOpen(false)
      setRejectReason('')
      setNotice(
        decision === 'ACCEPT'
          ? 'Final offer accepted! Your order is now queued for payout.'
          : 'Final offer rejected. Our operations team has been notified.'
      )
      await loadAuthenticatedOrder(order.id)
    } catch (err) {
      setError(err?.message || 'Could not record your offer response.')
    } finally {
      setOfferActionLoading(false)
    }
  }

  async function submitCancel() {
    if (!order || actionBusy) return
    if (cancelReason.trim().length < 3) {
      setError('Please enter a cancellation reason (at least 3 characters).')
      return
    }
    setActionBusy(true)
    setError('')
    try {
      await apiRequest(`/api/orders/${order.id}/cancel`, {
        method: 'POST',
        body: { reason: cancelReason.trim() },
      })
      setCancelOpen(false)
      setCancelReason('')
      setNotice('Pickup booking cancelled.')
      await loadAuthenticatedOrder(order.id)
    } catch (err) {
      setError(err?.message || 'Could not cancel booking.')
    } finally {
      setActionBusy(false)
    }
  }

  async function submitReschedule(e) {
    e.preventDefault()
    if (!order || actionBusy || !reschedSlotId) return
    setActionBusy(true)
    setError('')
    try {
      await apiRequest(`/api/orders/${order.id}/reschedule`, {
        method: 'POST',
        body: { pickupDate: reschedDate, pickupSlotId: reschedSlotId },
      })
      setReschedOpen(false)
      setNotice('Pickup slot rescheduled successfully.')
      await loadAuthenticatedOrder(order.id)
    } catch (err) {
      setError(err?.message || 'Could not reschedule pickup.')
    } finally {
      setActionBusy(false)
    }
  }

  if (confirmation && !auth.loading && !auth.user) {
    return (
      <EmptyState
        title="Sign in to view your booking"
        action={
          <Link className="button" to={`/login?next=${encodeURIComponent('/booking/' + (id || ''))}`}>
            Sign in
          </Link>
        }
      >
        For your privacy, booking addresses and offer actions require signing in to your SOREĽ account.
      </EmptyState>
    )
  }

  const activeOrder = order || publicOrder
  const currentStage = activeOrder ? statusToStage(activeOrder.status) : 0
  const activeSentOffer = (order?.offers || []).find((o) => o.status === 'SENT')
  const matchedModel = models.find(
    (m) =>
      m.id === order?.device_models?.slug ||
      m.name === (order?.model_name_snapshot || publicOrder?.device?.model)
  )
  const canCancel = Boolean(order && CUSTOMER_CANCELLABLE_STATUSES.has(order.status))
  const canReschedule = Boolean(order && CUSTOMER_RESCHEDULABLE_STATUSES.has(order.status))

  return (
    <div className="wrap page">
      <div className="page-head">
        <small>{brandName} · Orders</small>
        <h1>{confirmation ? 'Pickup booking confirmed' : 'Track your order'}</h1>
        <p>
          {confirmation
            ? 'Your pickup request is saved in our system. Track progress and review your final offer anytime.'
            : 'Follow your device from pickup through physical inspection, final offer, and payout.'}
        </p>
      </div>

      {!confirmation && (
        <form className="panel track-form" onSubmit={handleLookupSubmit}>
          <label>
            Order reference
            <input
              name="number"
              value={refInput}
              onChange={(e) => setRefInput(e.target.value)}
              required
              placeholder="SRL-261220-XXXXX"
              autoComplete="off"
            />
          </label>
          {!auth.user && (
            <label>
              Last 4 digits of mobile
              <input
                name="last4"
                inputMode="numeric"
                maxLength={4}
                pattern="[0-9]{4}"
                required
                value={phoneLast4}
                onChange={(e) => setPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="1234"
              />
            </label>
          )}
          <button className="button" disabled={loading}>
            <PackageSearch size={18} />
            {loading ? 'Searching...' : 'Find order'}
          </button>
          {!auth.user && (
            <p className="full">
              Want to respond to a final offer or reschedule pickup?{' '}
              <Link
                className="text-link"
                to={'/login?next=' + encodeURIComponent('/track?order=' + refInput)}
              >
                Sign in to your account
              </Link>
            </p>
          )}
        </form>
      )}

      {notice && (
        <div className="notice" role="status" style={{ marginBottom: 14 }}>
          <CheckCircle2 size={18} />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {loading && !activeOrder && (
        <div className="panel">
          <p>Loading order details...</p>
        </div>
      )}

      {activeOrder && (
        <div className="flow-grid">
          <motion.section
            className="panel"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            <div className="card-head">
              <div className="inline-label">
                <BadgeCheck size={20} />
                {ORDER_STATUS_META[activeOrder.status]?.label || activeOrder.status}
              </div>
              <h2>{confirmation ? 'Booking summary' : 'Order timeline'}</h2>
              <p className="order-id">{activeOrder.order_reference}</p>
            </div>

            {confirmation ? (
              <>
                <div className="notice">
                  <Truck size={18} />
                  <span>
                    Pickup requested for <strong>{activeOrder.pickup_date}</strong> ({activeOrder.pickup_slot_label}). Our team will confirm your slot and assign a pickup agent.
                  </span>
                </div>
                <h3>Before pickup</h3>
                <p>
                  Back up your data, sign out of iCloud or Google accounts, remove your SIM/SD card, and keep a valid government ID ready.
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <Link className="button" to={'/track?order=' + activeOrder.order_reference}>
                    Track this order
                  </Link>
                  <Link className="button secondary" to="/account/orders">
                    All my bookings
                  </Link>
                </div>
              </>
            ) : (
              <>
                <OrderTimeline stage={currentStage} status={activeOrder.status} />

                {/* Customer Final Offer Decision Box */}
                {order && order.status === 'OFFER_SENT' && activeSentOffer && (
                  <div className="notice" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10, marginTop: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ShieldCheck size={20} />
                      <strong>Final Inspected Offer (Revision #{activeSentOffer.revision_number})</strong>
                    </div>
                    <p style={{ margin: 0 }}>
                      Online estimate: <strong>{money(order.estimated_price)}</strong> · Actual final offer:{' '}
                      <strong style={{ fontSize: 18 }}>{money(activeSentOffer.offered_price)}</strong>
                    </p>
                    {activeSentOffer.notes && (
                      <p style={{ margin: 0, fontSize: 13.5 }}>Inspector notes: {activeSentOffer.notes}</p>
                    )}
                    {!rejectOpen ? (
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="button"
                          disabled={offerActionLoading}
                          onClick={() => submitOfferDecision('ACCEPT')}
                        >
                          <CheckCircle2 size={16} />
                          {offerActionLoading ? 'Submitting...' : 'Accept final offer'}
                        </button>
                        <button
                          type="button"
                          className="button secondary"
                          disabled={offerActionLoading}
                          onClick={() => setRejectOpen(true)}
                        >
                          <XCircle size={16} />
                          Reject offer
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <label>
                          Reason for rejecting
                          <input
                            required
                            minLength={3}
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="e.g., Expected a higher price"
                          />
                        </label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className="button"
                            disabled={offerActionLoading}
                            onClick={() => submitOfferDecision('REJECT')}
                          >
                            {offerActionLoading ? 'Submitting...' : 'Confirm rejection'}
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => setRejectOpen(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Customer-safe Inspection Summary */}
                {order?.inspection_summary && (
                  <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
                    <h3>Inspection status</h3>
                    <p style={{ margin: '4px 0' }}>
                      Status: <strong>{order.inspection_summary.status}</strong>
                      {order.inspection_summary.submitted_at
                        ? ` · Completed ${new Date(order.inspection_summary.submitted_at).toLocaleString('en-IN')}`
                        : ''}
                    </p>
                    {order.inspection_summary.display_condition && (
                      <p style={{ margin: '4px 0', fontSize: 14 }}>
                        Display: {order.inspection_summary.display_condition} · Body: {order.inspection_summary.body_condition}
                        {order.inspection_summary.battery_health_pct != null
                          ? ` · Battery: ${order.inspection_summary.battery_health_pct}%`
                          : ''}
                      </p>
                    )}
                  </div>
                )}

                {/* Payment Summary */}
                {order?.payments && order.payments.length > 0 && (
                  <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
                    <h3>Payment status</h3>
                    {order.payments.map((p) => (
                      <div key={p.id} className="notice" style={{ marginTop: 8 }}>
                        <span>
                          <strong>{money(p.amount)}</strong> via {p.method} · Status: <strong>{p.status}</strong>
                          {p.is_manual ? ' (Manual payment recorded by SOREĽ)' : ''}
                          {p.reference ? ` · Ref: ${p.reference}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Allowed Customer Pickup Actions */}
                {order && (canReschedule || canCancel) && (
                  <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      {canReschedule && !reschedOpen && (
                        <button type="button" className="button secondary" onClick={() => setReschedOpen(true)}>
                          <CalendarClock size={16} /> Reschedule pickup
                        </button>
                      )}
                      {canCancel && !cancelOpen && (
                        <button type="button" className="button secondary" onClick={() => setCancelOpen(true)}>
                          Cancel pickup
                        </button>
                      )}
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => loadAuthenticatedOrder(order.id)}
                      >
                        <RefreshCw size={15} /> Refresh
                      </button>
                    </div>

                    {reschedOpen && (
                      <form onSubmit={submitReschedule} className="notice" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                        <strong>Choose a new pickup date &amp; slot</strong>
                        <label>
                          Pickup date
                          <input
                            type="date"
                            min={localDay()}
                            required
                            value={reschedDate}
                            onChange={(e) => {
                              setReschedDate(e.target.value)
                              setReschedSlotId('')
                            }}
                          />
                        </label>
                        <label>
                          Available time slot
                          <select required value={reschedSlotId} onChange={(e) => setReschedSlotId(e.target.value)}>
                            <option value="">Select slot</option>
                            {reschedSlots.map((s) => (
                              <option key={s.id} value={s.id} disabled={s.is_available === false}>
                                {s.label} {s.is_available === false ? '(Full)' : typeof s.remaining === 'number' ? `(${s.remaining} left)` : ''}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button type="submit" className="button" disabled={actionBusy || !reschedSlotId}>
                            {actionBusy ? 'Saving...' : 'Save new slot'}
                          </button>
                          <button type="button" className="button secondary" onClick={() => setReschedOpen(false)}>
                            Close
                          </button>
                        </div>
                      </form>
                    )}

                    {cancelOpen && (
                      <div className="notice" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                        <strong>Cancel this pickup booking?</strong>
                        <label>
                          Cancellation reason
                          <input
                            required
                            minLength={3}
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            placeholder="Tell us why you are cancelling"
                          />
                        </label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button type="button" className="button" disabled={actionBusy} onClick={submitCancel}>
                            {actionBusy ? 'Cancelling...' : 'Yes, cancel booking'}
                          </button>
                          <button type="button" className="button secondary" onClick={() => setCancelOpen(false)}>
                            Keep booking
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </motion.section>

          <aside className="panel device-summary">
            <div className="device-frame">
              <DeviceImage
                model={
                  matchedModel || {
                    name: order?.model_name_snapshot || publicOrder?.device?.model || 'Smartphone',
                    image_url: order?.device_models?.image_url,
                  }
                }
              />
            </div>
            <h2>
              {order
                ? `${order.brand_name_snapshot || ''} ${order.model_name_snapshot || ''}`.trim()
                : `${publicOrder?.device?.brand || ''} ${publicOrder?.device?.model || ''}`.trim()}
            </h2>
            <p>{order ? order.variant_label_snapshot : publicOrder?.device?.variant}</p>
            <hr />
            <small>Initial online estimate</small>
            <h2>{money(activeOrder.estimated_price)}</h2>
            {activeOrder.actual_purchase_price != null && (
              <>
                <small>Actual inspected offer</small>
                <h2 style={{ color: 'var(--green)' }}>{money(activeOrder.actual_purchase_price)}</h2>
              </>
            )}
            <h3>Pickup details</h3>
            {order ? (
              <p>
                {order.customer_name}
                <br />
                {order.address_snapshot?.line1}
                {order.address_snapshot?.landmark ? `, ${order.address_snapshot.landmark}` : ''}
                <br />
                {order.city_name_snapshot}, {order.district_name_snapshot} {order.pincode_snapshot}
                <br />
                {order.pickup_date} · {order.pickup_slot_label}
                {order.pickup_summary?.status && (
                  <>
                    <br />
                    Pickup status: <strong>{PICKUP_STATUS_META[order.pickup_summary.status]?.label || order.pickup_summary.status}</strong>
                  </>
                )}
              </p>
            ) : (
              <p>
                {publicOrder?.location?.city}, {publicOrder?.location?.district}
                <br />
                {publicOrder?.pickup_date} · {publicOrder?.pickup_slot_label}
                <br />
                <small>Sign in to view full address and manage pickup.</small>
              </p>
            )}
          </aside>
        </div>
      )}

      {!confirmation && !activeOrder && !error && !loading && (
        <EmptyState title="Your timeline will appear here">
          Enter your SOREĽ order reference above, or sign in to view all bookings in your account.
        </EmptyState>
      )}
    </div>
  )
}
