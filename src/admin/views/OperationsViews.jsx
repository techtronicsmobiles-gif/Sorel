import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, ChevronLeft, ChevronRight, History, RefreshCw } from 'lucide-react'
import { apiRequest } from '../../services/api'
import { formatINR } from '../../lib/pricing'
import {
  INSPECTION_STATUSES,
  INSPECTION_STATUS_META,
  PICKUP_ALLOWED_TRANSITIONS,
  PICKUP_REASON_REQUIRED_STATUSES,
  PICKUP_STATUSES,
  PICKUP_STATUS_META,
} from '../../lib/order-state-machine'
import { hasPermissionInSet } from '../../lib/rbac'
import {
  useAdminAuth,
  useAdminQuery,
  useToast,
  Modal,
  StatusBadge,
  SkeletonRows,
  EmptyView,
  ErrorView,
} from '../components/AdminUI'

// ============================================================================
// PICKUP MANAGEMENT (Dropdowns, Filters, Reschedule, Reasons, Event History)
// ============================================================================
export function PickupsView() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [agentFilter, setAgentFilter] = useState('')
  const [form, setForm] = useState({
    orderId: '',
    agentId: '',
    scheduledDate: '',
    pickupSlotId: '',
    notes: '',
  })
  const [assigning, setAssigning] = useState(false)
  const [editModal, setEditModal] = useState(null)
  const [historyModal, setHistoryModal] = useState(null)

  const qs = new URLSearchParams()
  if (search.trim()) qs.set('search', search.trim())
  if (statusFilter) qs.set('status', statusFilter)
  if (dateFilter) qs.set('date', dateFilter)
  if (agentFilter) qs.set('agentId', agentFilter)

  const { data, loading, error, reload } = useAdminQuery(`/api/admin/pickups?${qs}`)
  const pickups = data?.items || []
  const agents = data?.agents || []
  const openOrders = data?.assignableOrders || []
  const slots = data?.slots || []

  function onSelectOrder(orderId) {
    const ord = openOrders.find((o) => o.id === orderId)
    setForm((prev) => ({
      ...prev,
      orderId,
      scheduledDate: ord?.pickup_date || prev.scheduledDate,
      pickupSlotId: ord?.pickup_slot_id || prev.pickupSlotId,
    }))
  }

  async function assign(e) {
    e.preventDefault()
    setAssigning(true)
    try {
      await apiRequest('/api/admin/pickups', {
        method: 'POST',
        body: {
          orderId: form.orderId,
          agentId: form.agentId,
          scheduledDate: form.scheduledDate || undefined,
          pickupSlotId: form.pickupSlotId || undefined,
          notes: form.notes,
        },
      })
      setForm({ orderId: '', agentId: '', scheduledDate: '', pickupSlotId: '', notes: '' })
      toast.push('Pickup agent assigned and booking scheduled.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setAssigning(false)
    }
  }

  async function savePickupUpdate(e) {
    e.preventDefault()
    if (!editModal) return
    if (
      PICKUP_REASON_REQUIRED_STATUSES.has(editModal.status) &&
      String(editModal.failureReason || '').trim().length < 3
    ) {
      toast.push(`Please enter a reason (min 3 chars) for ${editModal.status}.`, 'error')
      return
    }
    try {
      await apiRequest('/api/admin/pickups', {
        method: 'PATCH',
        body: {
          id: editModal.id,
          status: editModal.status,
          agentId: editModal.agentId || undefined,
          scheduledDate: editModal.scheduledDate || undefined,
          pickupSlotId: editModal.pickupSlotId || undefined,
          slotLabel: editModal.slotLabel || undefined,
          failureReason: editModal.failureReason || '',
          notes: editModal.notes || '',
          expectedUpdatedAt: editModal.updated_at,
        },
      })
      toast.push('Pickup updated successfully.')
      setEditModal(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Pickup Management</h1>
          <p>Assign pickup agents, reschedule slots, record doorstep progress, and track pickup history.</p>
        </div>
        <button type="button" className="sa-btn sa-btn-secondary" onClick={reload}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="sa-card">
        <div className="sa-card-head">
          <h2>Assign or Reassign Pickup Agent</h2>
        </div>
        <form onSubmit={assign} className="sa-form-grid">
          <label className="sa-field">
            Booking
            <select className="sa-select" required value={form.orderId} onChange={(e) => onSelectOrder(e.target.value)}>
              <option value="">Select open booking...</option>
              {openOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.order_reference} · {o.customer_name} ({o.city_name_snapshot})
                </option>
              ))}
            </select>
          </label>
          <label className="sa-field">
            Pickup Agent
            <select className="sa-select" required value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })}>
              <option value="">Select authorized agent...</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_name} ({a.roles.join(', ')})
                </option>
              ))}
            </select>
          </label>
          <label className="sa-field">
            Pickup Date
            <input className="sa-input" type="date" required value={form.scheduledDate} onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })} />
          </label>
          <label className="sa-field">
            Time Slot
            <select className="sa-select" value={form.pickupSlotId} onChange={(e) => setForm({ ...form, pickupSlotId: e.target.value })}>
              <option value="">Keep booking slot</option>
              {slots.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </label>
          <label className="sa-field">
            Assignment Notes
            <input className="sa-input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional dispatch note" />
          </label>
          <button type="submit" className="sa-btn" disabled={assigning}>
            {assigning ? 'Assigning...' : 'Assign Pickup'}
          </button>
        </form>
      </div>

      <div className="sa-card">
        <div className="sa-toolbar">
          <input
            className="sa-input"
            style={{ maxWidth: 250 }}
            placeholder="Search order ref, customer, city, agent..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="sa-select" style={{ width: 'auto' }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Pickup Statuses</option>
            {PICKUP_STATUSES.map((s) => (
              <option key={s} value={s}>{PICKUP_STATUS_META[s]?.label || s}</option>
            ))}
          </select>
          <select className="sa-select" style={{ width: 'auto' }} value={agentFilter} onChange={(e) => setAgentFilter(e.target.value)}>
            <option value="">All Agents</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>{a.full_name}</option>
            ))}
          </select>
          <input className="sa-input" type="date" style={{ width: 'auto' }} value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
          {(search || statusFilter || dateFilter || agentFilter) && (
            <button
              type="button"
              className="sa-btn sa-btn-ghost sa-btn-sm"
              onClick={() => { setSearch(''); setStatusFilter(''); setDateFilter(''); setAgentFilter('') }}
            >
              Clear
            </button>
          )}
        </div>

        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead>
              <tr>
                <th>Booking</th>
                <th>Customer &amp; Location</th>
                <th>Assigned Agent</th>
                <th>Schedule</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonRows rows={5} cols={6} />
            ) : pickups.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={6}>
                    <EmptyView
                      title="No pickup assignments found"
                      description="Assign an authorized pickup agent to any confirmed booking above."
                    />
                  </td>
                </tr>
              </tbody>
            ) : (
              <tbody>
                {pickups.map((p) => {
                  const meta = PICKUP_STATUS_META[p.status] || { label: p.status, tone: 'neutral' }
                  return (
                    <tr key={p.id}>
                      <td>
                        <Link to={`/admin/orders/${p.orders?.id}`} style={{ fontWeight: 700, color: '#073b31' }}>
                          {p.orders?.order_reference}
                        </Link>
                        <div style={{ fontSize: 11.5, color: '#556962' }}>
                          {p.orders?.brand_name_snapshot} {p.orders?.model_name_snapshot}
                        </div>
                      </td>
                      <td>
                        <div>{p.orders?.customer_name} · {p.orders?.customer_phone}</div>
                        <div style={{ fontSize: 11.5, color: '#556962' }}>
                          {p.orders?.city_name_snapshot}, {p.orders?.district_name_snapshot} ({p.orders?.pincode_snapshot})
                        </div>
                      </td>
                      <td>
                        <strong>{p.agent?.full_name || '—'}</strong>
                        {p.rescheduled_count > 0 && (
                          <div style={{ fontSize: 11, color: '#9a5b13' }}>Rescheduled {p.rescheduled_count}x</div>
                        )}
                      </td>
                      <td style={{ fontSize: 12 }}>
                        <div>{p.scheduled_date}</div>
                        <div style={{ color: '#556962' }}>{p.slot_label}</div>
                      </td>
                      <td>
                        <span className={`sa-badge ${meta.tone}`}>{meta.label}</span>
                        {p.failure_reason && (
                          <div style={{ fontSize: 11, color: '#b42318', marginTop: 3 }}>{p.failure_reason}</div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {!['PICKED_UP', 'CANCELLED'].includes(p.status) && (
                            <button
                              type="button"
                              className="sa-btn sa-btn-secondary sa-btn-sm"
                              onClick={() =>
                                setEditModal({
                                  id: p.id,
                                  currentStatus: p.status,
                                  status: p.status,
                                  agentId: p.agent_id,
                                  scheduledDate: p.scheduled_date,
                                  pickupSlotId: '',
                                  slotLabel: p.slot_label,
                                  failureReason: p.failure_reason || '',
                                  notes: '',
                                  updated_at: p.updated_at,
                                  orderRef: p.orders?.order_reference,
                                })
                              }
                            >
                              <CalendarClock size={12} /> Update
                            </button>
                          )}
                          <button
                            type="button"
                            className="sa-btn sa-btn-ghost sa-btn-sm"
                            onClick={() => setHistoryModal(p)}
                            title="Pickup History"
                          >
                            <History size={13} /> ({(p.pickup_events || []).length})
                          </button>
                          <Link to={`/admin/orders/${p.orders?.id}`} className="sa-btn sa-btn-ghost sa-btn-sm">
                            Order
                          </Link>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {editModal && (
        <Modal
          title={`Update Pickup · ${editModal.orderRef}`}
          onClose={() => setEditModal(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setEditModal(null)}>Cancel</button>
              <button type="submit" form="pickup-update-form" className="sa-btn">Save Update</button>
            </>
          }
        >
          <form id="pickup-update-form" onSubmit={savePickupUpdate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sa-field">
              Pickup Status
              <select className="sa-select" value={editModal.status} onChange={(e) => setEditModal({ ...editModal, status: e.target.value })}>
                <option value={editModal.currentStatus}>Keep: {PICKUP_STATUS_META[editModal.currentStatus]?.label}</option>
                {(PICKUP_ALLOWED_TRANSITIONS[editModal.currentStatus] || []).map((s) => (
                  <option key={s} value={s}>{PICKUP_STATUS_META[s]?.label || s}</option>
                ))}
              </select>
            </label>
            <label className="sa-field">
              Reassign Agent
              <select className="sa-select" value={editModal.agentId} onChange={(e) => setEditModal({ ...editModal, agentId: e.target.value })}>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.full_name}</option>
                ))}
              </select>
            </label>
            <div className="sa-form-grid">
              <label className="sa-field">
                Scheduled Date
                <input className="sa-input" type="date" value={editModal.scheduledDate} onChange={(e) => setEditModal({ ...editModal, scheduledDate: e.target.value })} />
              </label>
              <label className="sa-field">
                Slot
                <select className="sa-select" value={editModal.pickupSlotId} onChange={(e) => setEditModal({ ...editModal, pickupSlotId: e.target.value })}>
                  <option value="">Keep: {editModal.slotLabel}</option>
                  {slots.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
            </div>
            {PICKUP_REASON_REQUIRED_STATUSES.has(editModal.status) && (
              <label className="sa-field">
                Failure / Cancellation Reason (Required)
                <input className="sa-input" required minLength={3} value={editModal.failureReason} onChange={(e) => setEditModal({ ...editModal, failureReason: e.target.value })} placeholder="e.g. Customer unreachable at address" />
              </label>
            )}
            <label className="sa-field">
              Progress Notes
              <textarea className="sa-textarea" value={editModal.notes} onChange={(e) => setEditModal({ ...editModal, notes: e.target.value })} placeholder="Recorded in timestamped pickup history" />
            </label>
          </form>
        </Modal>
      )}

      {historyModal && (
        <Modal title={`Pickup History · ${historyModal.orders?.order_reference}`} onClose={() => setHistoryModal(null)}>
          {(historyModal.pickup_events || []).length === 0 ? (
            <EmptyView title="No events recorded yet" />
          ) : (
            <ul className="sa-timeline">
              {historyModal.pickup_events.map((ev) => (
                <li key={ev.id}>
                  <strong>{ev.event_type}</strong>{' '}
                  <span style={{ color: '#758a82' }}>
                    · {ev.actor?.full_name || 'Staff'} · {new Date(ev.created_at).toLocaleString('en-IN')}
                  </span>
                  {ev.notes && <div style={{ color: '#556962', marginTop: 2 }}>{ev.notes}</div>}
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </>
  )
}

// ============================================================================
// INSPECTIONS LIST (Pending Queue, Assignment, Recorded Inspections & KPIs)
// ============================================================================
export function InspectionsView() {
  const toast = useToast()
  const me = useAdminAuth()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [assignModal, setAssignModal] = useState(null)
  const [assignBusy, setAssignBusy] = useState(false)

  const qs = new URLSearchParams()
  if (search.trim()) qs.set('search', search.trim())
  if (status) qs.set('status', status)

  const { data, loading, error, reload } = useAdminQuery(`/api/admin/inspections?${qs}`)
  const rows = Array.isArray(data) ? data : data?.items || []
  const pendingOrders = Array.isArray(data) ? [] : data?.pendingOrders || []
  const inspectors = Array.isArray(data) ? [] : data?.inspectors || []
  const counts = data?.counts || {
    readyToInspect: 0,
    prePickup: 0,
    pending: 0,
    inProgress: 0,
    submitted: 0,
    verified: 0,
    rejected: 0,
  }

  const readyQueue = pendingOrders.filter((o) => o.stage === 'ready_for_inspection')
  const prePickupQueue = pendingOrders.filter((o) => o.stage === 'pre_pickup')

  const canAssign = hasPermissionInSet(me?.roles || [], me?.permissions || [], [
    'inspections.create',
    'inspections.approve',
    'orders.edit',
  ])

  async function saveAssignment(e) {
    e.preventDefault()
    if (!assignModal?.orderId || !assignModal?.inspectorId || assignBusy) return
    setAssignBusy(true)
    try {
      await apiRequest(`/api/admin/orders/${assignModal.orderId}/inspection/assign`, {
        method: 'POST',
        body: { inspectorId: assignModal.inspectorId, notes: assignModal.notes || '' },
      })
      toast.push('Inspector assigned.')
      setAssignModal(null)
      reload()
    } catch (err) {
      toast.push(err.message || 'Could not assign inspector.', 'error')
    } finally {
      setAssignBusy(false)
    }
  }

  function checklistSummary(findings) {
    const f = findings || {}
    const keys = ['touchscreen', 'cameras', 'audio', 'charging_port', 'buttons', 'connectivity', 'biometrics']
    const checked = keys.filter((k) => k in f)
    if (checked.length === 0) return '—'
    const passed = checked.filter((k) => Boolean(f[k])).length
    return `${passed}/${checked.length} OK`
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Inspections</h1>
          <p>Queue of collected devices awaiting inspection, inspector assignments, and verified physical records.</p>
        </div>
        <button type="button" className="sa-btn sa-btn-secondary" onClick={reload}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div className="sa-kpi-grid">
        <div className="sa-kpi">
          <span className="sa-kpi-label">Ready for Inspection</span>
          <span className="sa-kpi-value" style={{ color: counts.readyToInspect > 0 ? '#b45309' : undefined }}>
            {loading ? '—' : counts.readyToInspect}
          </span>
        </div>
        <div className="sa-kpi">
          <span className="sa-kpi-label">Draft / In Progress</span>
          <span className="sa-kpi-value">{loading ? '—' : counts.inProgress + counts.pending}</span>
        </div>
        <div className="sa-kpi">
          <span className="sa-kpi-label">Submitted</span>
          <span className="sa-kpi-value">{loading ? '—' : counts.submitted}</span>
        </div>
        <div className="sa-kpi">
          <span className="sa-kpi-label">Verified</span>
          <span className="sa-kpi-value" style={{ color: '#00684f' }}>{loading ? '—' : counts.verified}</span>
        </div>
        <div className="sa-kpi">
          <span className="sa-kpi-label">Rejected</span>
          <span className="sa-kpi-value" style={{ color: counts.rejected > 0 ? '#b42318' : undefined }}>
            {loading ? '—' : counts.rejected}
          </span>
        </div>
      </div>

      {error && <ErrorView message={error} onRetry={reload} />}

      {/* Collected devices ready for physical inspection */}
      <div className="sa-card">
        <div className="sa-card-head">
          <div>
            <h2>Devices Waiting for Inspection ({readyQueue.length})</h2>
            <span style={{ fontSize: 12, color: '#556962' }}>
              Collected bookings that still need a submitted physical inspection before a final offer can be sent.
            </span>
          </div>
        </div>
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead>
              <tr>
                <th>Booking</th>
                <th>Customer</th>
                <th>Device</th>
                <th>Location</th>
                <th>Estimate</th>
                <th>Order Status</th>
                <th>Inspection</th>
                <th></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonRows rows={3} cols={8} />
            ) : readyQueue.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={8}>
                    <EmptyView
                      title="No collected devices waiting"
                      description="When a pickup is marked Collected (VISITED), the booking appears here automatically."
                    />
                  </td>
                </tr>
              </tbody>
            ) : (
              <tbody>
                {readyQueue.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <strong>{o.order_reference}</strong>
                      <div style={{ fontSize: 11, color: '#758a82' }}>{o.pickup_date}</div>
                    </td>
                    <td>
                      <div>{o.customer_name}</div>
                      <div style={{ fontSize: 11.5, color: '#556962' }}>{o.customer_phone}</div>
                    </td>
                    <td>
                      <div>{o.brand_name_snapshot} {o.model_name_snapshot}</div>
                      <div style={{ fontSize: 11.5, color: '#556962' }}>{o.variant_label_snapshot || '—'}</div>
                    </td>
                    <td>{o.city_name_snapshot}, {o.district_name_snapshot}</td>
                    <td>{formatINR(o.estimated_price)}</td>
                    <td><StatusBadge status={o.status} /></td>
                    <td>
                      {o.inspection_status ? (
                        <StatusBadge status={o.inspection_status} domain="inspection" />
                      ) : (
                        <span className="sa-badge warning">Not Started</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        {canAssign && inspectors.length > 0 && (
                          <button
                            type="button"
                            className="sa-btn sa-btn-secondary sa-btn-sm"
                            onClick={() =>
                              setAssignModal({
                                orderId: o.id,
                                orderRef: o.order_reference,
                                inspectorId: o.inspector_id || '',
                                notes: '',
                              })
                            }
                          >
                            {o.inspector_id ? 'Reassign' : 'Assign'}
                          </button>
                        )}
                        <Link to={`/admin/orders/${o.id}#inspection`} className="sa-btn sa-btn-sm">
                          {o.inspection_id ? 'Continue' : 'Start Inspection'}
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {/* Recorded Inspections */}
      <div className="sa-card">
        <div className="sa-card-head">
          <h2>Recorded Inspections ({rows.length})</h2>
        </div>
        <div className="sa-toolbar">
          <input
            className="sa-input"
            style={{ maxWidth: 260 }}
            placeholder="Search booking ref, customer, model..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="sa-select" style={{ width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Inspection Statuses</option>
            {INSPECTION_STATUSES.map((s) => (
              <option key={s} value={s}>{INSPECTION_STATUS_META[s]?.label || s}</option>
            ))}
          </select>
        </div>
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead>
              <tr>
                <th>Booking</th>
                <th>Device</th>
                <th>Inspector</th>
                <th>Display / Body</th>
                <th>Battery</th>
                <th>Checks</th>
                <th>Photos</th>
                <th>IMEI</th>
                <th>Status</th>
                <th>Final Offer</th>
                <th></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonRows rows={4} cols={11} />
            ) : (rows || []).length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={11}>
                    <EmptyView
                      title="No inspections recorded yet"
                      description="Start an inspection from the waiting queue above or from any booking details page."
                    />
                  </td>
                </tr>
              </tbody>
            ) : (
              <tbody>
                {(rows || []).map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.orders?.order_reference}</strong></td>
                    <td>{r.orders?.brand_name_snapshot} {r.orders?.model_name_snapshot}</td>
                    <td>{r.inspector?.full_name || '—'}</td>
                    <td>
                      <div>{r.display_condition || 'Draft'} / {r.body_condition || 'Draft'}</div>
                      {r.water_damage_detected && <span className="sa-badge danger" style={{ marginTop: 3 }}>Water Damage</span>}
                    </td>
                    <td>{r.battery_health_pct != null ? `${r.battery_health_pct}%` : '—'}</td>
                    <td>{checklistSummary(r.functionality_findings)}</td>
                    <td>{r.photo_count || 0}</td>
                    <td style={{ fontFamily: 'monospace' }}>{r.imei_masked}</td>
                    <td><StatusBadge status={r.status} domain="inspection" /></td>
                    <td>{r.orders?.actual_purchase_price ? formatINR(r.orders.actual_purchase_price) : '—'}</td>
                    <td><Link to={`/admin/orders/${r.orders?.id}#inspection`} className="sa-btn sa-btn-secondary sa-btn-sm">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {!loading && prePickupQueue.length > 0 && (
        <div className="sa-card">
          <div className="sa-card-head">
            <div>
              <h3>Pre-Pickup Bookings ({prePickupQueue.length})</h3>
              <span style={{ fontSize: 12, color: '#556962' }}>
                These bookings must be marked Collected (VISITED) in Pickup Management before submitting a physical inspection. You may still save a draft.
              </span>
            </div>
            <Link to="/admin/pickups" className="sa-btn sa-btn-secondary sa-btn-sm">Open Pickups</Link>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {prePickupQueue.slice(0, 10).map((o) => (
              <Link
                key={o.id}
                to={`/admin/orders/${o.id}`}
                className="sa-btn sa-btn-secondary sa-btn-sm"
                style={{ fontWeight: 500 }}
              >
                {o.order_reference} · {o.model_name_snapshot} ({o.status.replace(/_/g, ' ')})
              </Link>
            ))}
          </div>
        </div>
      )}

      {assignModal && (
        <Modal
          title={`Assign Inspector · ${assignModal.orderRef}`}
          onClose={() => setAssignModal(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setAssignModal(null)}>Cancel</button>
              <button type="submit" form="insp-assign-form" className="sa-btn" disabled={assignBusy || !assignModal.inspectorId}>
                {assignBusy ? 'Assigning...' : 'Save Assignment'}
              </button>
            </>
          }
        >
          <form id="insp-assign-form" onSubmit={saveAssignment} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sa-field">
              Inspector
              <select
                className="sa-select"
                required
                value={assignModal.inspectorId}
                onChange={(e) => setAssignModal({ ...assignModal, inspectorId: e.target.value })}
              >
                <option value="">Select authorized inspector...</option>
                {inspectors.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.roles.join(', ')})
                  </option>
                ))}
              </select>
            </label>
            <label className="sa-field">
              Internal Handoff Note
              <textarea
                className="sa-textarea"
                value={assignModal.notes}
                onChange={(e) => setAssignModal({ ...assignModal, notes: e.target.value })}
                placeholder="Optional note visible only to staff"
              />
            </label>
          </form>
        </Modal>
      )}
    </>
  )
}

// ============================================================================
// CUSTOMERS DIRECTORY (Paginated, Disambiguated Support Ticket Counts!)
// ============================================================================
export function CustomersView() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const qs = new URLSearchParams({ page: String(page), limit: '30' })
  if (search.trim()) qs.set('search', search.trim())

  const { data, loading, error, reload } = useAdminQuery(`/api/admin/customers?${qs}`)
  const customers = Array.isArray(data) ? data : data?.items || []
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: customers.length }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Customers</h1>
          <p>Customer directory with live booking history and support ticket counts.</p>
        </div>
      </div>
      <div className="sa-card">
        <div className="sa-toolbar">
          <input
            className="sa-input"
            style={{ maxWidth: 280 }}
            placeholder="Search name, email, or phone..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          />
        </div>
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Customer</th><th>Phone</th><th>Email</th><th>Bookings</th><th>Completed</th><th>Tickets</th><th>Joined</th></tr></thead>
            {loading ? <SkeletonRows rows={5} cols={7} /> : customers.length === 0 ? (
              <tbody><tr><td colSpan={7}><EmptyView title="No customers found" /></td></tr></tbody>
            ) : (
              <tbody>
                {customers.map((c) => {
                  const orders = c.orders || []
                  const completed = orders.filter((o) => ['PURCHASE_COMPLETED', 'COMPLETED'].includes(o.status)).length
                  return (
                    <tr key={c.id}>
                      <td><strong>{c.full_name}</strong></td>
                      <td>{c.phone || '—'}</td>
                      <td style={{ color: '#556962' }}>{c.email || '—'}</td>
                      <td>{orders.length}</td>
                      <td>{completed}</td>
                      <td>{(c.support_tickets || []).length}</td>
                      <td style={{ fontSize: 12 }}>{new Date(c.created_at).toLocaleDateString('en-IN')}</td>
                    </tr>
                  )
                })}
              </tbody>
            )}
          </table>
        </div>
        <div className="sa-pagination">
          <span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} customers)</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" disabled={pagination.page <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft size={13} /> Prev
            </button>
            <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" disabled={pagination.page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight size={13} />
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

// ============================================================================
// INVENTORY MANAGEMENT (Editable Status, Grade, Storage & Refurbishment Cost)
// ============================================================================
export function InventoryView() {
  const toast = useToast()
  const [statusFilter, setStatusFilter] = useState('')
  const [editItem, setEditItem] = useState(null)
  const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : ''
  const { data: items = [], loading, error, reload } = useAdminQuery(`/api/admin/inventory${qs}`)

  async function saveItem(e) {
    e.preventDefault()
    if (!editItem) return
    try {
      await apiRequest('/api/admin/inventory', {
        method: 'PATCH',
        body: {
          id: editItem.id,
          status: editItem.status,
          condition_grade: editItem.condition_grade,
          storage_location: editItem.storage_location || '',
          refurbishment_cost: Number(editItem.refurbishment_cost || 0),
          notes: editItem.notes || '',
        },
      })
      toast.push('Inventory item updated and audited.')
      setEditItem(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Inventory</h1>
          <p>Acquired smartphones from completed customer purchases with audit trail.</p>
        </div>
      </div>
      <div className="sa-card">
        <div className="sa-toolbar">
          <select className="sa-select" style={{ width: 'auto' }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Inventory Statuses</option>
            {['ACQUIRED', 'IN_STORAGE', 'UNDER_REFURBISHMENT', 'READY_FOR_DISPOSITION', 'RESERVED', 'DISPOSED', 'ARCHIVED'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>SKU</th><th>Booking</th><th>Device</th><th>IMEI</th><th>Acquired</th><th>Refurb Cost</th><th>Grade</th><th>Storage</th><th>Status</th><th></th></tr></thead>
            {loading ? <SkeletonRows rows={4} cols={10} /> : (items || []).length === 0 ? (
              <tbody><tr><td colSpan={10}><EmptyView title="No inventory items yet" description="Completed purchase orders automatically appear here." /></td></tr></tbody>
            ) : (
              <tbody>
                {(items || []).map((it) => (
                  <tr key={it.id}>
                    <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{it.sku_code}</td>
                    <td>{it.orders?.order_reference}</td>
                    <td>{it.orders?.brand_name_snapshot || it.device_models?.brands?.name} {it.orders?.model_name_snapshot || it.device_models?.name}</td>
                    <td style={{ fontFamily: 'monospace' }}>{it.imei_masked}</td>
                    <td><strong style={{ color: '#00684f' }}>{formatINR(it.acquired_price)}</strong></td>
                    <td>{formatINR(it.refurbishment_cost || 0)}</td>
                    <td>{it.condition_grade}</td>
                    <td>{it.storage_location || '—'}</td>
                    <td><StatusBadge status={it.status} label={it.status} /></td>
                    <td>
                      <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => setEditItem({ ...it })}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {editItem && (
        <Modal
          title={`Edit Inventory · ${editItem.sku_code}`}
          onClose={() => setEditItem(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setEditItem(null)}>Cancel</button>
              <button type="submit" form="inv-edit-form" className="sa-btn">Save</button>
            </>
          }
        >
          <form id="inv-edit-form" onSubmit={saveItem} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sa-field">
              Status
              <select className="sa-select" value={editItem.status} onChange={(e) => setEditItem({ ...editItem, status: e.target.value })}>
                {['ACQUIRED', 'IN_STORAGE', 'UNDER_REFURBISHMENT', 'READY_FOR_DISPOSITION', 'RESERVED', 'DISPOSED', 'ARCHIVED'].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="sa-field">
              Condition Grade
              <select className="sa-select" value={editItem.condition_grade} onChange={(e) => setEditItem({ ...editItem, condition_grade: e.target.value })}>
                {['A+', 'A', 'B', 'C', 'D', 'PARTS'].map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
            <label className="sa-field">
              Storage Location / Bin
              <input className="sa-input" value={editItem.storage_location || ''} onChange={(e) => setEditItem({ ...editItem, storage_location: e.target.value })} placeholder="e.g. Nagercoil Vault - Shelf B2" />
            </label>
            <label className="sa-field">
              Refurbishment Cost (INR)
              <input className="sa-input" type="number" min={0} value={editItem.refurbishment_cost ?? 0} onChange={(e) => setEditItem({ ...editItem, refurbishment_cost: e.target.value })} />
            </label>
            <label className="sa-field">
              Notes
              <textarea className="sa-textarea" value={editItem.notes || ''} onChange={(e) => setEditItem({ ...editItem, notes: e.target.value })} />
            </label>
          </form>
        </Modal>
      )}
    </>
  )
}
