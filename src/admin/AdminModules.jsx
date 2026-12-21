import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Download, ChevronLeft, ChevronRight, ArrowLeft } from 'lucide-react'
import { apiRequest } from '../services/api'
import { getAccessToken } from '../lib/supabase/browser'
import { ALLOWED_TRANSITIONS, ORDER_STATUSES, ORDER_STATUS_META } from '../lib/order-state-machine'
import { formatINR } from '../lib/pricing'

function useAdminQuery(url) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)

  const reload = useCallback(() => {
    setTick((t) => t + 1)
  }, [])

  useEffect(() => {
    let active = true
    apiRequest(url)
      .then((res) => {
        if (!active) return
        setData(res)
        setError('')
      })
      .catch((err) => {
        if (!active) return
        setError(err.message || 'Request failed')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [url, tick])

  return { data, loading, error, reload }
}

function StatusPill({ status }) {
  const meta = ORDER_STATUS_META[status] || { label: status, tone: 'neutral' }
  const toneClass = {
    info: 'tone-info',
    warning: 'tone-warning',
    success: 'tone-success',
    danger: 'tone-danger',
    neutral: 'tone-neutral',
  }[meta.tone]
  return <span className={`sorel-admin-badge ${toneClass}`}>{meta.label}</span>
}

export function AdminDashboardView() {
  const [range, setRange] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [districtId, setDistrictId] = useState('')
  const [status, setStatus] = useState('')
  const [brandId, setBrandId] = useState('')

  const { data: meta } = useAdminQuery('/api/admin/meta')

  const qs = new URLSearchParams()
  if (range) qs.set('range', range)
  if (range === 'custom' && from) qs.set('from', from)
  if (range === 'custom' && to) qs.set('to', to)
  if (districtId) qs.set('districtId', districtId)
  if (status) qs.set('status', status)
  if (brandId) qs.set('brandId', brandId)

  const { data, loading, error, reload } = useAdminQuery(`/api/admin/dashboard?${qs}`)
  const kpis = data?.kpis || {}

  return (
    <>
      <div className="sorel-admin-card">
        <div className="sorel-admin-form-grid">
          <label>
            Time Period
            <select value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="">All Time</option>
              <option value="today">Today</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
              <option value="custom">Custom Range</option>
            </select>
          </label>
          {range === 'custom' && (
            <>
              <label>
                From
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label>
                To
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
            </>
          )}
          <label>
            District
            <select value={districtId} onChange={(e) => setDistrictId(e.target.value)}>
              <option value="">All Districts</option>
              {(meta?.districts || []).map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All Statuses</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>{ORDER_STATUS_META[s]?.label || s}</option>
              ))}
            </select>
          </label>
          <label>
            Brand
            <select value={brandId} onChange={(e) => setBrandId(e.target.value)}>
              <option value="">All Brands</option>
              {(meta?.brands || []).map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
          <button className="sorel-admin-btn secondary" type="button" onClick={reload}>
            Refresh
          </button>
        </div>
      </div>

      {loading && <p>Loading live dashboard statistics...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {data && (
        <>
          <div className="sorel-admin-grid">
            {[
              ['Total Bookings', kpis.totalBookings ?? 0],
              ['New Bookings', kpis.newBookings ?? 0],
              ['Pending Visits', kpis.pendingVisits ?? 0],
              ['Visited Bookings', kpis.visitedBookings ?? 0],
              ['Inspection Completed', kpis.inspectionCompleted ?? 0],
              ['Offers Sent', kpis.offersSent ?? 0],
              ['Accepted Offers', kpis.acceptedOffers ?? 0],
              ['Rejected Offers', kpis.rejectedOffers ?? 0],
              ['Payment Pending', kpis.paymentPending ?? 0],
              ['Payment Completed', kpis.paymentCompleted ?? 0],
              ['Completed Purchases', kpis.completedPurchases ?? 0],
              ['Total Paid (INR)', formatINR(kpis.totalPaidAmount || 0)],
            ].map(([label, val]) => (
              <div className="sorel-admin-card" key={label}>
                <small>{label}</small>
                <h2 style={{ marginTop: '0.35rem', color: '#073b31' }}>{val}</h2>
              </div>
            ))}
          </div>

          <div className="sorel-admin-card">
            <h3 style={{ marginBottom: '0.75rem' }}>District-wise Bookings</h3>
            {(data.districtBreakdown || []).length === 0 ? (
              <p>No bookings recorded for the selected filters.</p>
            ) : (
              <div className="sorel-admin-table-wrap">
                <table className="sorel-admin-table">
                  <thead>
                    <tr>
                      <th>District</th>
                      <th>Total Bookings</th>
                      <th>Completed Purchases</th>
                      <th>Total Spent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.districtBreakdown.map((d) => (
                      <tr key={d.district}>
                        <td><strong>{d.district}</strong></td>
                        <td>{d.total}</td>
                        <td>{d.completed}</td>
                        <td>{formatINR(d.totalSpent)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}

export function AdminOrdersView() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [districtId, setDistrictId] = useState('')
  const [brandId, setBrandId] = useState('')
  const [range, setRange] = useState('')
  const [exportErr, setExportErr] = useState('')

  const { data: meta } = useAdminQuery('/api/admin/meta')

  const qs = new URLSearchParams({ page: String(page), limit: '20' })
  if (search.trim()) qs.set('search', search.trim())
  if (status) qs.set('status', status)
  if (districtId) qs.set('districtId', districtId)
  if (brandId) qs.set('brandId', brandId)
  if (range) qs.set('range', range)

  const { data, loading, error } = useAdminQuery(`/api/admin/orders?${qs}`)
  const items = data?.items || []
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 }

  async function handleExportCsv() {
    setExportErr('')
    try {
      const token = await getAccessToken()
      const exportQs = new URLSearchParams()
      if (status) exportQs.set('status', status)
      if (districtId) exportQs.set('districtId', districtId)
      const res = await fetch(`/api/admin/export?${exportQs}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) throw new Error('Export failed.')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'sorel-bookings.csv'
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setExportErr(err.message)
    }
  }

  return (
    <>
      <div className="sorel-admin-card">
        <div className="sorel-admin-form-grid">
          <input
            placeholder="Search ID, name, mobile, or model..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          />
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
            <option value="">All Statuses</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>{ORDER_STATUS_META[s]?.label || s}</option>
            ))}
          </select>
          <select value={districtId} onChange={(e) => { setDistrictId(e.target.value); setPage(1) }}>
            <option value="">All Districts</option>
            {(meta?.districts || []).map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <select value={brandId} onChange={(e) => { setBrandId(e.target.value); setPage(1) }}>
            <option value="">All Brands</option>
            {(meta?.brands || []).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <select value={range} onChange={(e) => { setRange(e.target.value); setPage(1) }}>
            <option value="">All Dates</option>
            <option value="today">Today</option>
            <option value="week">This Week</option>
            <option value="month">This Month</option>
          </select>
          <button type="button" className="sorel-admin-btn secondary" onClick={handleExportCsv}>
            <Download size={14} /> Export CSV
          </button>
        </div>
        {exportErr && <div className="sorel-admin-error" style={{ marginTop: '0.75rem' }}>{exportErr}</div>}
      </div>

      {loading && <p>Loading bookings...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {!loading && !error && (
        <div className="sorel-admin-card sorel-admin-table-wrap">
          <table className="sorel-admin-table">
            <thead>
              <tr>
                <th>Booking Ref</th>
                <th>Customer</th>
                <th>Device</th>
                <th>Estimated Price</th>
                <th>Actual Offer</th>
                <th>Location</th>
                <th>Booking Date</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((o) => (
                <tr key={o.id}>
                  <td><strong>{o.order_reference}</strong></td>
                  <td>
                    {o.customer_name}
                    <br /><small>{o.customer_phone}</small>
                  </td>
                  <td>
                    {o.brand_name_snapshot || o.device_models?.brands?.name}{' '}
                    {o.model_name_snapshot || o.device_models?.name}
                    <br /><small>{o.variant_label_snapshot || o.device_variants?.label}</small>
                  </td>
                  <td>{formatINR(o.estimated_price)}</td>
                  <td>
                    <strong>
                      {o.actual_purchase_price ? formatINR(o.actual_purchase_price) : '—'}
                    </strong>
                  </td>
                  <td>
                    {o.city_name_snapshot || '—'}, {o.district_name_snapshot || '—'}
                  </td>
                  <td><small>{new Date(o.created_at).toLocaleDateString('en-IN')}</small></td>
                  <td><StatusPill status={o.status} /></td>
                  <td>
                    <Link className="sorel-admin-btn secondary" to={`/admin/orders/${o.id}`}>
                      View
                    </Link>
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr><td colSpan={9}>No bookings found matching your filters.</td></tr>
              )}
            </tbody>
          </table>

          <div className="sorel-admin-pagination">
            <small>Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total bookings)</small>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                className="sorel-admin-btn secondary"
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={14} /> Prev
              </button>
              <button
                type="button"
                className="sorel-admin-btn secondary"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export function AdminOrderDetailView() {
  const { id } = useParams()
  const { data: order, loading, error, reload } = useAdminQuery(`/api/admin/orders/${id}`)

  if (loading) return <p>Loading booking details...</p>
  if (error) return <div className="sorel-admin-error">{error}</div>
  if (!order) return <div className="sorel-admin-error">Booking not found.</div>

  return (
    <AdminOrderDetailContent
      key={`${order.id}-${order.updated_at || ''}-${order.inspections?.updated_at || ''}`}
      id={id}
      order={order}
      reload={reload}
    />
  )
}

function AdminOrderDetailContent({ id, order, reload }) {
  const [nextStatus, setNextStatus] = useState('')
  const [statusReason, setStatusReason] = useState('')
  const [statusMsg, setStatusMsg] = useState('')

  const [inspection, setInspection] = useState(() => ({
    displayCondition: order.inspections?.display_condition || '',
    bodyCondition: order.inspections?.body_condition || '',
    batteryHealthPct: order.inspections?.battery_health_pct ?? 85,
    repairHistoryNotes: order.inspections?.repair_history_notes || '',
    waterDamageDetected: Boolean(order.inspections?.water_damage_detected),
    imei: '',
    imeiVerified: Boolean(order.inspections?.imei_verified),
    internalRemarks: order.inspections?.internal_remarks || '',
  }))
  const [inspMsg, setInspMsg] = useState('')

  const [offerPrice, setOfferPrice] = useState(() =>
    order.actual_purchase_price ? String(order.actual_purchase_price) : ''
  )
  const [offerNotes, setOfferNotes] = useState('')
  const [offerMsg, setOfferMsg] = useState('')

  const [payment, setPayment] = useState(() => ({
    amount: order.actual_purchase_price ? String(order.actual_purchase_price) : '',
    method: 'UPI',
    beneficiaryName: order.customer_name || '',
    beneficiaryMaskedAccount: '',
    transactionReference: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    status: 'PAID',
    remarks: '',
    completePurchase: true,
  }))
  const [payMsg, setPayMsg] = useState('')

  async function handleStatusUpdate(e) {
    e.preventDefault()
    setStatusMsg('')
    try {
      await apiRequest(`/api/admin/orders/${id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus, reason: statusReason },
      })
      setNextStatus('')
      setStatusReason('')
      setStatusMsg('Status updated and logged.')
      reload()
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`)
    }
  }

  async function handleSaveInspection(e) {
    e.preventDefault()
    setInspMsg('')
    try {
      await apiRequest(`/api/admin/orders/${id}/inspection`, {
        method: 'POST',
        body: { ...inspection, batteryHealthPct: Number(inspection.batteryHealthPct) },
      })
      setInspMsg('Physical inspection saved.')
      reload()
    } catch (err) {
      setInspMsg(`Error: ${err.message}`)
    }
  }

  async function handleSendOffer(e) {
    e.preventDefault()
    setOfferMsg('')
    try {
      const res = await apiRequest(`/api/admin/orders/${id}/offer`, {
        method: 'POST',
        body: { offeredPrice: Number(offerPrice), notes: offerNotes },
      })
      setOfferMsg(`Final offer revision #${res.offer.revision_number} sent (${formatINR(res.offer.offered_price)}). Waiting for customer response.`)
      setOfferNotes('')
      reload()
    } catch (err) {
      setOfferMsg(`Error: ${err.message}`)
    }
  }

  async function handleRecordPayment(e) {
    e.preventDefault()
    setPayMsg('')
    try {
      await apiRequest(`/api/admin/orders/${id}/payment`, {
        method: 'POST',
        body: { ...payment, amount: Number(payment.amount) },
      })
      setPayMsg('Payment recorded successfully.')
      reload()
    } catch (err) {
      setPayMsg(`Error: ${err.message}`)
    }
  }

  const allowedNext = ALLOWED_TRANSITIONS[order.status] || []
  const assessmentEntries = Object.entries(order.assessment_answers_snapshot || {})
  const canRecordPayment = ['OFFER_ACCEPTED', 'PAYMENT_PENDING', 'PAYMENT_COMPLETED'].includes(order.status)

  return (
    <>
      <div>
        <Link to="/admin/orders" className="sorel-admin-btn secondary">
          <ArrowLeft size={14} /> Back to All Bookings
        </Link>
      </div>

      {/* Header + Price Distinction */}
      <div className="sorel-admin-card" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '1rem', alignItems: 'center' }}>
        <div>
          <small>Booking Reference</small>
          <h2 style={{ color: '#073b31' }}>{order.order_reference}</h2>
          <div style={{ marginTop: '0.35rem' }}><StatusPill status={order.status} /></div>
        </div>
        <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
          <div>
            <small>Customer Estimated Price</small>
            <h3 style={{ color: '#526760' }}>{formatINR(order.estimated_price)}</h3>
          </div>
          <div>
            <small>Actual Offered / Purchase Price</small>
            <h3 style={{ color: '#00684f' }}>
              {order.actual_purchase_price ? formatINR(order.actual_purchase_price) : 'Not offered yet'}
            </h3>
          </div>
        </div>
      </div>

      {/* Customer & Device Info */}
      <div className="sorel-admin-two-col">
        <div className="sorel-admin-card">
          <h3>Customer Information</h3>
          <dl className="sorel-admin-dl">
            <dt>Name</dt><dd>{order.customer_name}</dd>
            <dt>Mobile</dt><dd>{order.customer_phone}</dd>
            <dt>Email</dt><dd>{order.customer_email || '—'}</dd>
            <dt>Address</dt><dd>{order.address_snapshot?.line1} {order.address_snapshot?.line2} {order.address_snapshot?.landmark}</dd>
            <dt>District / City</dt><dd>{order.district_name_snapshot || order.districts?.name} · {order.city_name_snapshot || order.cities?.name}</dd>
            <dt>Pincode</dt><dd>{order.pincode_snapshot || order.pincodes?.code}</dd>
            <dt>Pickup Slot</dt><dd>{order.pickup_date} · {order.pickup_slot_label}</dd>
          </dl>
        </div>

        <div className="sorel-admin-card">
          <h3>Device Information</h3>
          <dl className="sorel-admin-dl">
            <dt>Brand</dt><dd>{order.brand_name_snapshot || order.device_models?.brands?.name}</dd>
            <dt>Model</dt><dd>{order.model_name_snapshot || order.device_models?.name}</dd>
            <dt>Variant</dt><dd>{order.variant_label_snapshot || order.device_variants?.label}</dd>
            <dt>Estimated Price</dt><dd><strong>{formatINR(order.estimated_price)}</strong></dd>
            <dt>Verified IMEI</dt><dd>{order.imei_masked}</dd>
            <dt>Customer Response</dt><dd>{order.customer_offer_response || 'PENDING'}</dd>
          </dl>
          {assessmentEntries.length > 0 && (
            <div style={{ marginTop: '0.75rem' }}>
              <small><strong>Customer Assessment Answers</strong></small>
              <ul className="sorel-admin-answers">
                {assessmentEntries.map(([k, v]) => (
                  <li key={k}><span>{k.replace(/_/g, ' ')}:</span> <strong>{String(v)}</strong></li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Status Update */}
      <div className="sorel-admin-card">
        <h3>Update Booking Status</h3>
        {allowedNext.length === 0 ? (
          <p>This booking is in a final status.</p>
        ) : (
          <form onSubmit={handleStatusUpdate} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
            <select required value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
              <option value="">Select next allowed status...</option>
              {allowedNext.map((s) => (
                <option key={s} value={s}>{ORDER_STATUS_META[s]?.label || s}</option>
              ))}
            </select>
            <input placeholder="Reason / remarks (required for cancel)" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} />
            <button type="submit" className="sorel-admin-btn" disabled={!nextStatus}>Update Status</button>
          </form>
        )}
        {statusMsg && <p style={{ marginTop: '0.5rem', fontSize: '0.86rem' }}>{statusMsg}</p>}
      </div>

      {/* Admin Physical Inspection */}
      <div className="sorel-admin-card">
        <h3>Admin Physical Inspection</h3>
        <form onSubmit={handleSaveInspection} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
          <label>Display Condition<input required value={inspection.displayCondition} onChange={(e) => setInspection({ ...inspection, displayCondition: e.target.value })} placeholder="e.g. Minor scratches" /></label>
          <label>Body Condition<input required value={inspection.bodyCondition} onChange={(e) => setInspection({ ...inspection, bodyCondition: e.target.value })} placeholder="e.g. Clean, 1 dent" /></label>
          <label>Battery Health (%)<input type="number" min={0} max={100} value={inspection.batteryHealthPct} onChange={(e) => setInspection({ ...inspection, batteryHealthPct: e.target.value })} /></label>
          <label>15-Digit IMEI (masked after save)<input maxLength={15} value={inspection.imei} onChange={(e) => setInspection({ ...inspection, imei: e.target.value.replace(/\D/g, '') })} placeholder="Optional to update" /></label>
          <label>Repair History<input value={inspection.repairHistoryNotes} onChange={(e) => setInspection({ ...inspection, repairHistoryNotes: e.target.value })} placeholder="Screen/battery/board history" /></label>
          <label>Internal Remarks<input value={inspection.internalRemarks} onChange={(e) => setInspection({ ...inspection, internalRemarks: e.target.value })} placeholder="Notes for records" /></label>
          <label className="sorel-admin-check"><input type="checkbox" checked={inspection.imeiVerified} onChange={(e) => setInspection({ ...inspection, imeiVerified: e.target.checked })} /> IMEI Verified</label>
          <label className="sorel-admin-check"><input type="checkbox" checked={inspection.waterDamageDetected} onChange={(e) => setInspection({ ...inspection, waterDamageDetected: e.target.checked })} /> Water Damage Detected</label>
          <button type="submit" className="sorel-admin-btn">Save Physical Inspection</button>
        </form>
        {inspMsg && <p style={{ marginTop: '0.5rem', fontSize: '0.86rem' }}>{inspMsg}</p>}
      </div>

      {/* Purchase Decision & Final Offer */}
      <div className="sorel-admin-card">
        <h3>Admin Purchase Decision — Final Offer</h3>
        <p style={{ fontSize: '0.85rem', marginTop: '0.25rem' }}>
          Customer Estimated Price: <strong>{formatINR(order.estimated_price)}</strong>. Enter the actual agreed purchase price after inspection. Sending a new price creates a new revision and waits for customer acceptance.
        </p>
        <form onSubmit={handleSendOffer} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
          <label>
            ACTUAL PURCHASE PRICE (INR)
            <input type="number" min={1} required value={offerPrice} onChange={(e) => setOfferPrice(e.target.value)} placeholder="e.g. 24500" />
          </label>
          <label>
            Offer Notes (visible to customer)
            <input value={offerNotes} onChange={(e) => setOfferNotes(e.target.value)} placeholder="Reason for price adjustment" />
          </label>
          <button type="submit" className="sorel-admin-btn">Send Final Offer to Customer</button>
        </form>
        {offerMsg && <p style={{ marginTop: '0.5rem', fontSize: '0.86rem' }}>{offerMsg}</p>}

        {(order.offers || []).length > 0 && (
          <div className="sorel-admin-table-wrap" style={{ marginTop: '1rem' }}>
            <table className="sorel-admin-table">
              <thead>
                <tr><th>Revision</th><th>Estimated Snapshot</th><th>Offered Price</th><th>Status</th><th>Notes</th><th>Created</th></tr>
              </thead>
              <tbody>
                {order.offers.map((off) => (
                  <tr key={off.id}>
                    <td>#{off.revision_number}</td>
                    <td>{formatINR(off.estimated_price_snapshot)}</td>
                    <td><strong>{formatINR(off.offered_price)}</strong></td>
                    <td><span className="sorel-admin-badge">{off.status}</span></td>
                    <td>{off.notes || off.response_reason || '—'}</td>
                    <td><small>{new Date(off.created_at).toLocaleString('en-IN')}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Payment Recording */}
      <div className="sorel-admin-card">
        <h3>Payment Recording</h3>
        {!canRecordPayment ? (
          <p style={{ fontSize: '0.86rem' }}>Payment can be recorded only after the customer accepts the final offer.</p>
        ) : (
          <form onSubmit={handleRecordPayment} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
            <label>Amount (INR)<input type="number" required value={payment.amount} onChange={(e) => setPayment({ ...payment, amount: e.target.value })} /></label>
            <label>Method
              <select value={payment.method} onChange={(e) => setPayment({ ...payment, method: e.target.value })}>
                <option value="UPI">UPI</option>
                <option value="IMPS">IMPS</option>
                <option value="NEFT">NEFT</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
              </select>
            </label>
            <label>Transaction Reference<input required value={payment.transactionReference} onChange={(e) => setPayment({ ...payment, transactionReference: e.target.value })} placeholder="UTR / Ref No" /></label>
            <label>Payment Date<input type="date" required value={payment.paymentDate} onChange={(e) => setPayment({ ...payment, paymentDate: e.target.value })} /></label>
            <label>Payment Status
              <select value={payment.status} onChange={(e) => setPayment({ ...payment, status: e.target.value })}>
                <option value="PAID">Paid / Completed</option>
                <option value="PENDING">Pending</option>
              </select>
            </label>
            <label>Remarks<input value={payment.remarks} onChange={(e) => setPayment({ ...payment, remarks: e.target.value })} placeholder="Optional notes" /></label>
            <label className="sorel-admin-check"><input type="checkbox" checked={payment.completePurchase} onChange={(e) => setPayment({ ...payment, completePurchase: e.target.checked })} /> Mark Purchase Completed &amp; Add to Inventory</label>
            <button type="submit" className="sorel-admin-btn">Record Payment</button>
          </form>
        )}
        {payMsg && <p style={{ marginTop: '0.5rem', fontSize: '0.86rem' }}>{payMsg}</p>}
      </div>

      {/* Immutable Status History */}
      <div className="sorel-admin-card">
        <h3>Order Status History</h3>
        <div className="sorel-admin-table-wrap" style={{ marginTop: '0.5rem' }}>
          <table className="sorel-admin-table">
            <thead><tr><th>Time</th><th>Previous</th><th>New</th><th>By</th><th>Reason</th></tr></thead>
            <tbody>
              {(order.order_status_history || []).map((h) => (
                <tr key={h.id}>
                  <td><small>{new Date(h.created_at).toLocaleString('en-IN')}</small></td>
                  <td>{h.from_status || '—'}</td>
                  <td><StatusPill status={h.to_status} /></td>
                  <td>{h.actor_role || '—'}</td>
                  <td>{h.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

export function AdminInventoryView() {
  const { data, loading, error } = useAdminQuery('/api/admin/inventory')
  return (
    <>
      {loading && <p>Loading completed purchases...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {data && (
        <div className="sorel-admin-card sorel-admin-table-wrap">
          <table className="sorel-admin-table">
            <thead>
              <tr><th>SKU</th><th>Booking Ref</th><th>Device</th><th>IMEI</th><th>Acquired Price</th><th>Status</th><th>Acquired On</th></tr>
            </thead>
            <tbody>
              {data.map((item) => (
                <tr key={item.id}>
                  <td><strong>{item.sku_code}</strong></td>
                  <td>{item.orders?.order_reference}</td>
                  <td>{item.orders?.brand_name_snapshot || item.device_models?.brands?.name} {item.orders?.model_name_snapshot || item.device_models?.name}</td>
                  <td>{item.imei_masked}</td>
                  <td><strong>{formatINR(item.acquired_price)}</strong></td>
                  <td><span className="sorel-admin-badge">{item.status}</span></td>
                  <td><small>{new Date(item.acquired_at).toLocaleDateString('en-IN')}</small></td>
                </tr>
              ))}
              {data.length === 0 && <tr><td colSpan={7}>No completed purchases in inventory yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export function AdminAuditLogsView() {
  const { data, loading, error } = useAdminQuery('/api/admin/audit-logs')
  return (
    <>
      {loading && <p>Loading audit logs...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {data && (
        <div className="sorel-admin-card sorel-admin-table-wrap">
          <table className="sorel-admin-table">
            <thead>
              <tr><th>Timestamp (UTC)</th><th>Actor</th><th>Action</th><th>Entity</th></tr>
            </thead>
            <tbody>
              {data.map((log) => (
                <tr key={log.id}>
                  <td><small>{new Date(log.created_at).toISOString()}</small></td>
                  <td>{log.actor?.full_name || log.actor_role || 'System'}</td>
                  <td><strong>{log.action}</strong></td>
                  <td>{log.entity_type} · {log.entity_id || '—'}</td>
                </tr>
              ))}
              {data.length === 0 && <tr><td colSpan={4}>No audit entries yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
