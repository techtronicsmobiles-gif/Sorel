import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { apiRequest } from '../services/api'
import { ALLOWED_TRANSITIONS, ORDER_STATUSES } from '../lib/order-state-machine'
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

export function AdminDashboardView() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const qs = new URLSearchParams()
  if (from) qs.set('from', from)
  if (to) qs.set('to', to)
  const { data, loading, error, reload } = useAdminQuery(`/api/admin/dashboard?${qs}`)
  const kpis = data?.kpis || {}

  return (
    <>
      <div className="sorel-admin-card" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 'auto' }} />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 'auto' }} />
        <button className="sorel-admin-btn secondary" onClick={reload}>Refresh</button>
      </div>
      {loading && <p>Loading live dashboard metrics...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {data && (
        <>
          <div className="sorel-admin-grid">
            {[
              ['Total Bookings', kpis.totalBookings ?? 0],
              ['New Requests', kpis.newRequests ?? 0],
              ['Confirmed Orders', kpis.confirmedOrders ?? 0],
              ['Pickups Scheduled', kpis.pickupsScheduled ?? 0],
              ['Pending Inspections', kpis.pendingInspections ?? 0],
              ['Offers Awaiting Response', kpis.offersAwaitingResponse ?? 0],
              ['Payments Pending', kpis.paymentsPending ?? 0],
              ['Completed Orders', kpis.completedOrders ?? 0],
              ['Cancelled / Rejected', kpis.cancelledOrders ?? 0],
              ['Purchase Expenditure', formatINR(kpis.purchaseExpenditure || 0)],
              ['Operational Expenses', formatINR(kpis.operationalExpenses || 0)],
              ['Active Inventory', kpis.inventoryCount ?? 0],
            ].map(([label, val]) => (
              <div className="sorel-admin-card" key={label}>
                <small>{label}</small>
                <h2 style={{ marginTop: '0.35rem', color: '#073b31' }}>{val}</h2>
              </div>
            ))}
          </div>
          <div className="sorel-admin-card">
            <h3 style={{ marginBottom: '0.75rem' }}>District-wise Performance</h3>
            {(data.districtPerformance || []).length === 0 ? (
              <p>No district bookings recorded yet.</p>
            ) : (
              <div className="sorel-admin-table-wrap">
                <table className="sorel-admin-table">
                  <thead>
                    <tr><th>District</th><th>Bookings</th><th>Completed</th><th>Expenditure</th></tr>
                  </thead>
                  <tbody>
                    {data.districtPerformance.map((d) => (
                      <tr key={d.district}>
                        <td><strong>{d.district}</strong></td>
                        <td>{d.bookings}</td>
                        <td>{d.completed}</td>
                        <td>{formatINR(d.expenditure)}</td>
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
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const qs = new URLSearchParams()
  if (search.trim()) qs.set('search', search.trim())
  if (status) qs.set('status', status)
  const { data, loading, error } = useAdminQuery(`/api/admin/orders?${qs}`)
  const items = data?.items || []

  return (
    <>
      <div className="sorel-admin-card sorel-admin-form-grid">
        <input placeholder="Search order ref, customer, phone..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All Statuses</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      {loading && <p>Loading orders...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {!loading && !error && (
        <div className="sorel-admin-card sorel-admin-table-wrap">
          <table className="sorel-admin-table">
            <thead>
              <tr><th>Ref</th><th>Customer</th><th>Device</th><th>District / City</th><th>Amount</th><th>Status</th><th>Action</th></tr>
            </thead>
            <tbody>
              {items.map((o) => (
                <tr key={o.id}>
                  <td><strong>{o.order_reference}</strong></td>
                  <td>{o.customer_name}<br /><small>{o.customer_phone}</small></td>
                  <td>{o.device_models?.brands?.name} {o.device_models?.name}<br /><small>{o.device_variants?.label}</small></td>
                  <td>{o.districts?.name} · {o.cities?.name}</td>
                  <td>{formatINR(o.final_offer_price || o.estimated_price)}</td>
                  <td><span className="sorel-admin-badge">{o.status}</span></td>
                  <td><Link className="sorel-admin-btn secondary" to={`/admin/orders/${o.id}`}>Open</Link></td>
                </tr>
              ))}
              {items.length === 0 && <tr><td colSpan={7}>No orders found.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export function AdminOrderDetailView() {
  const { id } = useParams()
  const { data: order, loading, error, reload } = useAdminQuery(`/api/orders/${id}`)
  const [nextStatus, setNextStatus] = useState('')
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState('')

  async function submitTransition(e) {
    e.preventDefault()
    setMsg('')
    try {
      await apiRequest(`/api/admin/orders/${id}`, { method: 'PATCH', body: { status: nextStatus, reason } })
      setNextStatus('')
      setReason('')
      setMsg('Status updated and recorded in audit log.')
      reload()
    } catch (err) {
      setMsg(err.message)
    }
  }

  if (loading) return <p>Loading order details...</p>
  if (error) return <div className="sorel-admin-error">{error}</div>

  const allowed = ALLOWED_TRANSITIONS[order.status] || []
  return (
    <>
      <div className="sorel-admin-card">
        <h2>{order.order_reference} · <span className="sorel-admin-badge">{order.status}</span></h2>
        <p>{order.customer_name} ({order.customer_phone}) · {order.cities?.name}, {order.districts?.name}</p>
        <p>Device: <strong>{order.device_models?.brands?.name} {order.device_models?.name} ({order.device_variants?.label})</strong></p>
        <p>Estimate: <strong>{formatINR(order.estimated_price)}</strong> · Final Offer: <strong>{order.final_offer_price ? formatINR(order.final_offer_price) : 'Pending'}</strong> · IMEI: {order.imei_masked}</p>
      </div>
      <div className="sorel-admin-card">
        <h3>Server-Validated Status Transition</h3>
        <form onSubmit={submitTransition} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
          <select required value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
            <option value="">Select next allowed status...</option>
            {allowed.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <input placeholder="Reason / notes" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="sorel-admin-btn" type="submit" disabled={!nextStatus}>Apply Status</button>
        </form>
        {msg && <p style={{ marginTop: '0.5rem' }}>{msg}</p>}
      </div>
    </>
  )
}

export function AdminInspectionsView() {
  const { data, loading, error, reload } = useAdminQuery('/api/admin/inspections')
  const [form, setForm] = useState({ orderId: '', imei: '', displayCondition: 'Flawless', bodyCondition: 'Like New', batteryHealthPct: 90, imeiVerified: true, waterDamageDetected: false })
  const [msg, setMsg] = useState('')

  async function submitInspection(e) {
    e.preventDefault()
    setMsg('')
    try {
      const res = await apiRequest('/api/admin/inspections', {
        method: 'POST',
        body: { ...form, batteryHealthPct: Number(form.batteryHealthPct), answers: { display_condition: 'flawless', body_condition: 'flawless' } },
      })
      setMsg(`Final Offer Generated: ${formatINR(res.finalQuotation.final_amount)}`)
      reload()
    } catch (err) {
      setMsg(err.message)
    }
  }

  return (
    <>
      <div className="sorel-admin-card">
        <h3>Submit Physical Inspection &amp; Generate Final Offer</h3>
        <form onSubmit={submitInspection} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
          <input required placeholder="Order UUID" value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })} />
          <input required maxLength={15} placeholder="15-digit IMEI" value={form.imei} onChange={(e) => setForm({ ...form, imei: e.target.value.replace(/\D/g, '') })} />
          <input required placeholder="Display Condition" value={form.displayCondition} onChange={(e) => setForm({ ...form, displayCondition: e.target.value })} />
          <input required placeholder="Body Condition" value={form.bodyCondition} onChange={(e) => setForm({ ...form, bodyCondition: e.target.value })} />
          <input type="number" min={0} max={100} placeholder="Battery %" value={form.batteryHealthPct} onChange={(e) => setForm({ ...form, batteryHealthPct: e.target.value })} />
          <button className="sorel-admin-btn" type="submit">Submit &amp; Generate Offer</button>
        </form>
        {msg && <p style={{ marginTop: '0.5rem' }}>{msg}</p>}
      </div>
      {loading && <p>Loading inspections...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {data && (
        <div className="sorel-admin-card sorel-admin-table-wrap">
          <table className="sorel-admin-table">
            <thead><tr><th>Order</th><th>Device</th><th>IMEI</th><th>Battery</th><th>Final Offer</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((i) => (
                <tr key={i.id}>
                  <td>{i.orders?.order_reference}</td>
                  <td>{i.orders?.device_models?.brands?.name} {i.orders?.device_models?.name}</td>
                  <td>{i.imei_masked}</td>
                  <td>{i.battery_health_pct}%</td>
                  <td>{i.orders?.final_offer_price ? formatINR(i.orders.final_offer_price) : '—'}</td>
                  <td><span className="sorel-admin-badge">{i.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export function AdminPickupsView() {
  const { data, loading, error, reload } = useAdminQuery('/api/admin/pickups')
  const [form, setForm] = useState({ orderId: '', agentId: '', scheduledDate: '', slotLabel: '10:00 AM - 01:00 PM' })
  const [msg, setMsg] = useState('')

  async function assign(e) {
    e.preventDefault()
    setMsg('')
    try {
      await apiRequest('/api/admin/pickups', { method: 'POST', body: form })
      setMsg('Pickup agent assigned.')
      reload()
    } catch (err) {
      setMsg(err.message)
    }
  }

  async function updateStatus(id, status) {
    await apiRequest('/api/admin/pickups', { method: 'PATCH', body: { id, status } })
    reload()
  }

  return (
    <>
      <div className="sorel-admin-card">
        <h3>Assign Pickup Agent</h3>
        <form onSubmit={assign} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
          <input required placeholder="Order UUID" value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })} />
          <input required placeholder="Agent Profile UUID" value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })} />
          <input required type="date" value={form.scheduledDate} onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })} />
          <input required placeholder="Slot" value={form.slotLabel} onChange={(e) => setForm({ ...form, slotLabel: e.target.value })} />
          <button className="sorel-admin-btn" type="submit">Assign</button>
        </form>
        {msg && <p style={{ marginTop: '0.5rem' }}>{msg}</p>}
      </div>
      {loading && <p>Loading pickups...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {data && (
        <div className="sorel-admin-card sorel-admin-table-wrap">
          <table className="sorel-admin-table">
            <thead><tr><th>Order</th><th>Agent</th><th>Schedule</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td>{p.orders?.order_reference}</td>
                  <td>{p.agent?.full_name}</td>
                  <td>{p.scheduled_date} · {p.slot_label}</td>
                  <td><span className="sorel-admin-badge">{p.status}</span></td>
                  <td style={{ display: 'flex', gap: '0.4rem' }}>
                    <button className="sorel-admin-btn secondary" onClick={() => updateStatus(p.id, 'PICKED_UP')}>Picked Up</button>
                    <button className="sorel-admin-btn danger" onClick={() => updateStatus(p.id, 'FAILED')}>Failed</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export function AdminPaymentsView() {
  const { data, loading, error, reload } = useAdminQuery('/api/admin/payments')
  const [form, setForm] = useState({ orderId: '', method: 'UPI', beneficiaryName: '', beneficiaryMaskedAccount: '' })
  const [msg, setMsg] = useState('')

  async function initiate(e) {
    e.preventDefault()
    setMsg('')
    try {
      await apiRequest('/api/admin/payments', {
        method: 'POST',
        body: { ...form, idempotencyKey: `payout-${form.orderId}-${Date.now()}` },
      })
      setMsg('Payout initiated (awaiting verified gateway webhook).')
      reload()
    } catch (err) {
      setMsg(err.message)
    }
  }

  return (
    <>
      <div className="sorel-admin-card">
        <h3>Initiate Verified Payout</h3>
        <form onSubmit={initiate} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
          <input required placeholder="Order UUID" value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })} />
          <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
            <option value="UPI">UPI</option><option value="IMPS">IMPS</option><option value="NEFT">NEFT</option>
          </select>
          <input required placeholder="Beneficiary Name" value={form.beneficiaryName} onChange={(e) => setForm({ ...form, beneficiaryName: e.target.value })} />
          <input required placeholder="Masked UPI / Account" value={form.beneficiaryMaskedAccount} onChange={(e) => setForm({ ...form, beneficiaryMaskedAccount: e.target.value })} />
          <button className="sorel-admin-btn" type="submit">Initiate Payout</button>
        </form>
        {msg && <p style={{ marginTop: '0.5rem' }}>{msg}</p>}
      </div>
      {loading && <p>Loading payments...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {data && (
        <div className="sorel-admin-card sorel-admin-table-wrap">
          <table className="sorel-admin-table">
            <thead><tr><th>Order</th><th>Beneficiary</th><th>Method</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td>{p.orders?.order_reference}</td>
                  <td>{p.beneficiary_name} ({p.beneficiary_masked_account})</td>
                  <td>{p.method}</td>
                  <td>{formatINR(p.amount)}</td>
                  <td><span className="sorel-admin-badge">{p.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export function AdminGenericResourceView({ endpoint, title, columns, createConfig }) {
  const { data, loading, error, reload } = useAdminQuery(endpoint)
  const [form, setForm] = useState(createConfig?.initial || {})
  const [msg, setMsg] = useState('')

  async function handleCreate(e) {
    e.preventDefault()
    setMsg('')
    try {
      await apiRequest(createConfig.postUrl || endpoint, {
        method: createConfig.method || 'POST',
        body: createConfig.buildBody ? createConfig.buildBody(form) : form,
      })
      setForm(createConfig.initial || {})
      setMsg('Saved successfully.')
      reload()
    } catch (err) {
      setMsg(err.message)
    }
  }

  const rows = Array.isArray(data) ? data : data?.items || data?.versions || data?.pincodes || data?.districts || data?.roles || data?.rows || []

  return (
    <>
      {createConfig && (
        <div className="sorel-admin-card">
          <h3>{createConfig.heading}</h3>
          <form onSubmit={handleCreate} className="sorel-admin-form-grid" style={{ marginTop: '0.75rem' }}>
            {createConfig.fields.map((f) => (
              <input
                key={f.key}
                type={f.type || 'text'}
                required={f.required}
                placeholder={f.placeholder}
                value={form[f.key] ?? ''}
                onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
              />
            ))}
            <button className="sorel-admin-btn" type="submit">{createConfig.cta || 'Save'}</button>
          </form>
          {msg && <p style={{ marginTop: '0.5rem' }}>{msg}</p>}
        </div>
      )}
      {loading && <p>Loading {title.toLowerCase()}...</p>}
      {error && <div className="sorel-admin-error">{error}</div>}
      {!loading && !error && (
        <div className="sorel-admin-card sorel-admin-table-wrap">
          <table className="sorel-admin-table">
            <thead>
              <tr>{columns.map((c) => <th key={c.label}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={row.id || row.key || idx}>
                  {columns.map((c) => <td key={c.label}>{c.render(row)}</td>)}
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={columns.length}>No records found.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
