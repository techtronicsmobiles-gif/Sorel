import { bannerUrl } from '../../lib/bannerUrl'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, MessageSquare, Plus, RefreshCw } from 'lucide-react'
import { apiRequest, buildApiUrl } from '../../services/api'
import { getAccessToken } from '../../lib/supabase/browser'
import { formatINR } from '../../lib/pricing'
import {
  useAdminQuery,
  useToast,
  ImageUploader,
  ConfirmDialog,
  Modal,
  StatusBadge,
  SkeletonRows,
  EmptyView,
  ErrorView,
} from '../components/AdminUI'

// FINANCE: Payments & Payouts
export function PaymentsView({ title = 'Payments & Payouts' }) {
  const { data: rows = [], loading, error, reload } = useAdminQuery('/api/admin/payments')
  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>{title}</h1>
          <p>Manually recorded admin payouts and verified gateway transactions.</p>
        </div>
        <button type="button" className="sa-btn sa-btn-secondary" onClick={reload}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>
      <div className="sa-card">
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Order</th><th>Beneficiary</th><th>Method</th><th>Mode</th><th>Amount</th><th>Reference</th><th>Recorded By</th><th>Date</th><th>Status</th></tr></thead>
            {loading ? <SkeletonRows rows={4} cols={9} /> : (rows || []).length === 0 ? (
              <tbody><tr><td colSpan={9}><EmptyView title="No payments recorded yet" /></td></tr></tbody>
            ) : (
              <tbody>
                {(rows || []).map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.orders?.order_reference}</strong></td>
                    <td>{p.beneficiary_name}</td>
                    <td>{p.method}</td>
                    <td>
                      <span className={`sa-badge ${p.is_manual ? 'warning' : 'success'}`}>
                        {p.is_manual ? 'Manual' : 'Gateway'}
                      </span>
                    </td>
                    <td><strong style={{ color: '#00684f' }}>{formatINR(p.amount)}</strong></td>
                    <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{p.gateway_reference || p.gateway_payout_id}</td>
                    <td style={{ fontSize: 12 }}>{p.recorder?.full_name || '—'}</td>
                    <td style={{ fontSize: 12 }}>{p.payment_date || new Date(p.created_at).toLocaleDateString('en-IN')}</td>
                    <td><StatusBadge status={p.status} label={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>
    </>
  )
}

export function ExpensesView() {
  const toast = useToast()
  const [form, setForm] = useState({ category: 'refurbishment', description: '', amount: '', incurred_on: new Date().toISOString().slice(0, 10) })
  const { data: rows = [], loading, error, reload } = useAdminQuery('/api/admin/expenses')

  async function add(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/expenses', { method: 'POST', body: { ...form, amount: Number(form.amount) } })
      setForm({ category: 'refurbishment', description: '', amount: '', incurred_on: new Date().toISOString().slice(0, 10) })
      toast.push('Expense recorded.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head"><div><h1>Expenses</h1><p>Track repair, refurbishment, logistics, and operational costs.</p></div></div>
      <div className="sa-card">
        <form onSubmit={add} className="sa-form-grid">
          <label className="sa-field">Category
            <select className="sa-select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {['repair', 'refurbishment', 'logistics', 'packaging', 'operations', 'other'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="sa-field">Description<input className="sa-input" required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label className="sa-field">Amount (INR)<input className="sa-input" type="number" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
          <label className="sa-field">Date<input className="sa-input" type="date" value={form.incurred_on} onChange={(e) => setForm({ ...form, incurred_on: e.target.value })} /></label>
          <button type="submit" className="sa-btn"><Plus size={14} /> Record Expense</button>
        </form>
      </div>
      <div className="sa-card">
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th></tr></thead>
            {loading ? <SkeletonRows rows={3} cols={4} /> : (rows || []).length === 0 ? (
              <tbody><tr><td colSpan={4}><EmptyView title="No expenses recorded yet" /></td></tr></tbody>
            ) : (
              <tbody>
                {(rows || []).map((ex) => (
                  <tr key={ex.id}>
                    <td>{ex.incurred_on}</td>
                    <td style={{ textTransform: 'capitalize' }}>{ex.category}</td>
                    <td>{ex.description}</td>
                    <td><strong>{formatINR(ex.amount)}</strong></td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>
    </>
  )
}

export function ReportsView() {
  const { data, loading, error, reload } = useAdminQuery('/api/admin/dashboard')
  async function exportCsv() {
    const token = await getAccessToken()
    const res = await fetch(buildApiUrl('/api/admin/export?type=bookings'), { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'sorel-financial-report.csv'
    a.click()
    URL.revokeObjectURL(url)
  }
  return (
    <>
      <div className="sa-page-head">
        <div><h1>Financial Reports</h1><p>Export real booking and payout summaries.</p></div>
        <button type="button" className="sa-btn" onClick={exportCsv}><Download size={14} /> Export CSV</button>
      </div>
      {error && <ErrorView message={error} onRetry={reload} />}
      <div className="sa-kpi-grid">
        <div className="sa-kpi"><span className="sa-kpi-label">Total Bookings</span><span className="sa-kpi-value">{loading ? '—' : data?.kpis?.totalBookings ?? 0}</span></div>
        <div className="sa-kpi"><span className="sa-kpi-label">Completed Purchases</span><span className="sa-kpi-value">{loading ? '—' : data?.kpis?.completedOrders ?? 0}</span></div>
        <div className="sa-kpi"><span className="sa-kpi-label">Total Acquisition Expenditure</span><span className="sa-kpi-value">{loading ? '—' : formatINR(data?.kpis?.totalExpenditure || 0)}</span></div>
        <div className="sa-kpi"><span className="sa-kpi-label">Pending Payouts</span><span className="sa-kpi-value">{loading ? '—' : data?.kpis?.pendingPayouts ?? 0}</span></div>
      </div>
    </>
  )
}

// TEAM: Employees & Roles
export function EmployeesView() {
  const toast = useToast()
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', role_id: '' })
  const [inviting, setInviting] = useState(false)
  const [toggleTarget, setToggleTarget] = useState(null)
  const [territoryTarget, setTerritoryTarget] = useState(null)
  const [assignBusy, setAssignBusy] = useState(false)
  const { data: employees = [], loading, error, reload } = useAdminQuery('/api/admin/employees')
  const { data: rolesData } = useAdminQuery('/api/admin/roles')
  const { data: meta } = useAdminQuery('/api/admin/meta')

  async function invite(e) {
    e.preventDefault()
    if (inviting) return
    setInviting(true)
    try {
      await apiRequest('/api/admin/employees', { method: 'POST', body: form })
      setForm({ full_name: '', email: '', phone: '', role_id: '' })
      toast.push('Employee invitation sent.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setInviting(false)
    }
  }

  async function assignDistrict(e) {
    e.preventDefault()
    if (!territoryTarget?.userId || !territoryTarget?.districtId || assignBusy) return
    setAssignBusy(true)
    try {
      await apiRequest('/api/admin/employees', {
        method: 'POST',
        body: { action: 'assign_city', userId: territoryTarget.userId, districtId: territoryTarget.districtId },
      })
      toast.push(`Assigned district to ${territoryTarget.name}.`)
      setTerritoryTarget(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setAssignBusy(false)
    }
  }

  async function confirmToggle() {
    if (!toggleTarget) return
    try {
      await apiRequest('/api/admin/employees', {
        method: 'PATCH',
        body: { id: toggleTarget.id, is_active: !toggleTarget.is_active },
      })
      toast.push(`${toggleTarget.full_name} ${toggleTarget.is_active ? 'deactivated' : 'activated'}.`)
      setToggleTarget(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head"><div><h1>Employees</h1><p>Manage team accounts, roles, and service territories.</p></div></div>
      <div className="sa-card">
        <form onSubmit={invite} className="sa-form-grid">
          <label className="sa-field">Full Name<input className="sa-input" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></label>
          <label className="sa-field">Email<input className="sa-input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label className="sa-field">Role
            <select className="sa-select" value={form.role_id} onChange={(e) => setForm({ ...form, role_id: e.target.value })}>
              <option value="">Select Role</option>
              {(rolesData?.roles || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <button type="submit" className="sa-btn" disabled={inviting}><Plus size={14} /> {inviting ? 'Inviting...' : 'Invite Employee'}</button>
        </form>
      </div>
      <div className="sa-card">
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Territories</th><th>MFA</th><th>Status</th><th>Action</th></tr></thead>
            {loading ? <SkeletonRows rows={3} cols={7} /> : (
              <tbody>
                {(employees || []).map((emp) => {
                  const districts = (emp.user_city_assignments || [])
                    .map((a) => a.cities?.name || a.districts?.name)
                    .filter(Boolean)
                  return (
                    <tr key={emp.id}>
                      <td><strong>{emp.full_name}</strong></td>
                      <td>{emp.email}</td>
                      <td>{(emp.user_roles || []).map((u) => u.roles?.name).filter(Boolean).join(', ') || '—'}</td>
                      <td>{districts.length ? districts.join(', ') : <span style={{ color: '#758a82' }}>Unassigned</span>}</td>
                      <td>{emp.mfa_enforced ? 'Enforced' : 'Optional'}</td>
                      <td><span className={`sa-badge ${emp.is_active ? 'success' : 'neutral'}`}>{emp.is_active ? 'Active' : 'Inactive'}</span></td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="sa-btn sa-btn-secondary sa-btn-sm"
                            onClick={() => setTerritoryTarget({ userId: emp.id, name: emp.full_name, districtId: '' })}
                          >
                            Assign District
                          </button>
                          <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => setToggleTarget(emp)}>
                            {emp.is_active ? 'Deactivate' : 'Activate'}
                          </button>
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

      {territoryTarget && (
        <Modal
          title={`Assign District · ${territoryTarget.name}`}
          onClose={() => setTerritoryTarget(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setTerritoryTarget(null)}>Cancel</button>
              <button type="submit" form="emp-territory-form" className="sa-btn" disabled={assignBusy || !territoryTarget.districtId}>
                {assignBusy ? 'Assigning...' : 'Assign District'}
              </button>
            </>
          }
        >
          <form id="emp-territory-form" onSubmit={assignDistrict} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#556962' }}>
              City-scoped employees (e.g. City Managers, Pickup Agents, Inspection Agents) only see orders in their assigned districts unless individually assigned to a record.
            </p>
            <label className="sa-field">
              District
              <select className="sa-select" required value={territoryTarget.districtId} onChange={(e) => setTerritoryTarget({ ...territoryTarget, districtId: e.target.value })}>
                <option value="">Select district...</option>
                {(meta?.districts || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          </form>
        </Modal>
      )}

      {toggleTarget && (
        <ConfirmDialog
          title={`${toggleTarget.is_active ? 'Deactivate' : 'Activate'} ${toggleTarget.full_name}?`}
          message="Deactivated employees immediately lose access to all admin APIs."
          confirmLabel={toggleTarget.is_active ? 'Deactivate' : 'Activate'}
          danger={toggleTarget.is_active}
          onConfirm={confirmToggle}
          onCancel={() => setToggleTarget(null)}
        />
      )}
    </>
  )
}

export function RolesView() {
  const { data, loading, error, reload } = useAdminQuery('/api/admin/roles')
  return (
    <>
      <div className="sa-page-head"><div><h1>Roles &amp; Permissions</h1><p>Server-enforced RBAC matrix backed by PostgreSQL Row Level Security.</p></div></div>
      {error && <ErrorView message={error} onRetry={reload} />}
      {loading ? <div className="sa-card"><p>Loading roles...</p></div> : (
        <div className="sa-grid-2">
          {(data?.roles || []).map((r) => (
            <div className="sa-card" key={r.id}>
              <div className="sa-card-head">
                <div><h3>{r.name}</h3><span style={{ fontSize: 11.5, fontFamily: 'monospace', color: '#758a82' }}>{r.code}</span></div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {r.requires_city_scope && <span className="sa-badge warning">City-Scoped</span>}
                  {r.requires_mfa && <span className="sa-badge info">MFA</span>}
                </div>
              </div>
              <p style={{ fontSize: 12.5, color: '#556962', margin: '0 0 10px' }}>{r.description}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {r.code === 'super_admin' ? <span className="sa-badge success">ALL PERMISSIONS (*)</span> : (r.role_permissions || []).map((rp) => (
                  <span key={rp.permission_id} className="sa-badge neutral">{rp.permissions?.code}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

// WEBSITE MANAGEMENT: Banners, FAQs, Support, Settings
const emptyBanner = { title: '', subtitle: '', image_url: '', banner_href: '/sell', cta_label: '', cta_href: '', secondary_cta_label: '', secondary_cta_href: '', display_order: 100 }

export function BannersView() {
  const toast = useToast()
  const [form, setForm] = useState(emptyBanner)
  const [editing, setEditing] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const busy = uploading || saving
  const { data: rows, loading, error, reload } = useAdminQuery('/api/admin/cms?resource=banners')

  function selectBanner(banner) {
    setEditing(banner?.id || null)
    setForm(banner ? Object.fromEntries(Object.keys(emptyBanner).map(key => [key, banner[key] ?? ''])) : emptyBanner)
  }

  function field(key, value) {
    setForm(previous => ({ ...previous, [key]: value }))
  }

  async function save(event) {
    event.preventDefault()
    if (busy) return
    const payload = { ...form, title: form.title.trim(), display_order: Number(form.display_order) }
    for (const key of ['image_url', 'banner_href', 'cta_href', 'secondary_cta_href']) {
      payload[key] = bannerUrl(form[key])
      if (form[key].trim() && !payload[key]) {
        toast.push('Enter a valid website path or HTTP(S) URL.', 'error')
        return
      }
    }
    setSaving(true)
    try {
      await apiRequest('/api/admin/cms', {
        method: editing ? 'PATCH' : 'POST',
        body: { resource: 'banners', id: editing, payload },
      })
      toast.push(editing ? 'Banner updated.' : 'Banner added.')
      selectBanner(null)
      reload()
    } catch (err) { toast.push(err.message, 'error') }
    finally { setSaving(false) }
  }

  async function toggleBanner(banner) {
    setSaving(true)
    try {
      await apiRequest('/api/admin/cms', { method: 'PATCH', body: { resource: 'banners', id: banner.id, payload: { is_active: !banner.is_active } } })
      toast.push(banner.is_active ? 'Banner hidden.' : 'Banner activated.')
      reload()
    } catch (err) { toast.push(err.message, 'error') }
    finally { setSaving(false) }
  }

  return (
    <>
      <div className="sa-page-head"><div><h1>Banners</h1><p>Manage promotional banners for the website.</p></div></div>
      <div className="sa-card"><form onSubmit={save}>
        <fieldset disabled={saving} className="sa-form-grid">
          <legend>{editing ? 'Edit banner' : 'New banner'}</legend>
          <label className="sa-field">Title (optional)<input className="sa-input" value={form.title} onChange={e => field('title', e.target.value)} /></label>
          <label className="sa-field">Subtitle<input className="sa-input" value={form.subtitle} onChange={e => field('subtitle', e.target.value)} /></label>
          <label className="sa-field">Image URL or site path<input className="sa-input" disabled={uploading} placeholder="/images/summer-offer.webp" value={form.image_url} onChange={e => field('image_url', e.target.value)} /></label>
          <ImageUploader label="Upload banner image" uploadUrl="/api/admin/banners/upload" value={bannerUrl(form.image_url)} onChange={url => field('image_url', url)} onBusyChange={setUploading} />
          <label className="sa-field">Display order<input className="sa-input" type="number" required step="1" value={form.display_order} onChange={e => field('display_order', e.target.value)} /></label>
          <label className="sa-field">Banner destination<input className="sa-input" placeholder="/sell or https://..." value={form.banner_href} onChange={e => field('banner_href', e.target.value)} /></label>
          {[['cta_label', 'cta_href'], ['secondary_cta_label', 'secondary_cta_href']].map(([labelKey, linkKey], index) => (
            <fieldset key={labelKey} className="banner-action-fields">
              <legend>Button {index + 1} (optional)</legend>
              <label className="sa-field">Text<input className="sa-input" required={Boolean(form[linkKey].trim())} value={form[labelKey]} onChange={e => field(labelKey, e.target.value)} /></label>
              <label className="sa-field">Destination<input className="sa-input" required={Boolean(form[labelKey].trim())} placeholder="/sell" value={form[linkKey]} onChange={e => field(linkKey, e.target.value)} /></label>
            </fieldset>
          ))}
          <button type="submit" disabled={busy} className="sa-btn">{editing ? 'Save changes' : 'Add Banner'}</button>
          {editing && <button type="button" disabled={busy} className="sa-btn sa-btn-secondary" onClick={() => selectBanner(null)}>Cancel</button>}
        </fieldset>
      </form></div>
      <div className="sa-card">
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap"><table className="sa-table">
          <thead><tr><th>Title</th><th>Placement</th><th>Order</th><th>Status</th><th>Action</th></tr></thead>
          {loading ? <SkeletonRows rows={2} cols={5} /> : (
            <tbody>
              {!rows?.length && <tr><td colSpan={5}><EmptyView title="No banners configured" /></td></tr>}
              {rows?.map(b => <tr key={b.id}>
                <td><strong>{b.title?.trim() || b.banner_href || 'Untitled banner'}</strong></td><td>{b.placement}</td><td>{b.display_order}</td>
                <td><span className={b.is_active ? 'sa-badge success' : 'sa-badge neutral'}>{b.is_active ? 'Active' : 'Hidden'}</span></td>
                <td><button type="button" disabled={busy} className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => selectBanner(b)}>Edit</button>
                  <button type="button" disabled={busy} className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => toggleBanner(b)}>{b.is_active ? 'Hide' : 'Show'}</button></td>
              </tr>)}
            </tbody>
          )}
        </table></div>
      </div>
    </>
  )
}

export function FaqsView() {
  const toast = useToast()
  const [form, setForm] = useState({ category: 'general', question: '', answer: '' })
  const { data: rows = [], loading, error, reload } = useAdminQuery('/api/admin/cms?resource=faqs')
  async function add(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/cms', { method: 'POST', body: { resource: 'faqs', payload: { ...form, is_active: true } } })
      setForm({ category: 'general', question: '', answer: '' })
      toast.push('FAQ added.')
      reload()
    } catch (err) { toast.push(err.message, 'error') }
  }
  async function toggleFaq(f) {
    try {
      await apiRequest('/api/admin/cms', { method: 'PATCH', body: { resource: 'faqs', id: f.id, payload: { is_active: !f.is_active } } })
      toast.push('FAQ visibility updated.')
      reload()
    } catch (err) { toast.push(err.message, 'error') }
  }
  return (
    <>
      <div className="sa-page-head"><div><h1>FAQs</h1><p>Manage frequently asked questions served live to the customer homepage.</p></div></div>
      <div className="sa-card"><form onSubmit={add} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <input className="sa-input" required placeholder="Question" value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} />
        <textarea className="sa-textarea" required placeholder="Answer" value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} />
        <div><button type="submit" className="sa-btn"><Plus size={14} /> Add FAQ</button></div>
      </form></div>
      <div className="sa-card">
        {error && <ErrorView message={error} onRetry={reload} />}
        {loading ? <p>Loading FAQs...</p> : (rows || []).map((f) => (
          <div key={f.id} style={{ padding: '10px 0', borderBottom: '1px solid #e2e8e5', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <strong>{f.question}</strong>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#556962' }}>{f.answer}</p>
            </div>
            <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => toggleFaq(f)}>
              {f.is_active ? 'Disable' : 'Enable'}
            </button>
          </div>
        ))}
      </div>
    </>
  )
}

// SUPPORT TICKETS (Full detail modal, staff assignment, status/priority, public replies & internal notes)
export function SupportView() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [selected, setSelected] = useState(null)
  const [replyBody, setReplyBody] = useState('')
  const [isInternal, setIsInternal] = useState(false)
  const [editStatus, setEditStatus] = useState('')
  const [editPriority, setEditPriority] = useState('')
  const [editAssignee, setEditAssignee] = useState('')
  const [saving, setSaving] = useState(false)

  const qs = new URLSearchParams()
  if (search.trim()) qs.set('search', search.trim())
  if (statusFilter) qs.set('status', statusFilter)

  const { data, loading, error, reload } = useAdminQuery(`/api/admin/support?${qs}`)
  const rows = Array.isArray(data) ? data : data?.items || []
  const staff = data?.staff || []

  function openTicket(t) {
    setSelected(t)
    setEditStatus(t.status)
    setEditPriority(t.priority)
    setEditAssignee(t.assigned_to || '')
    setReplyBody('')
    setIsInternal(false)
  }

  async function saveTicketUpdate(e) {
    e.preventDefault()
    if (!selected) return
    setSaving(true)
    try {
      await apiRequest('/api/admin/support', {
        method: 'PATCH',
        body: {
          ticketId: selected.id,
          status: editStatus,
          priority: editPriority,
          assignedTo: editAssignee || null,
          replyBody: replyBody.trim() || undefined,
          isInternal,
        },
      })
      toast.push(replyBody.trim() ? 'Ticket updated and reply saved.' : 'Ticket updated.')
      setSelected(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Support Tickets</h1>
          <p>Customer inquiries, staff assignments, public replies, and internal resolution notes.</p>
        </div>
        <button type="button" className="sa-btn sa-btn-secondary" onClick={reload}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>
      <div className="sa-card">
        <div className="sa-toolbar">
          <input className="sa-input" style={{ maxWidth: 260 }} placeholder="Search ticket #, subject, customer, order..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="sa-select" style={{ width: 'auto' }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            {['OPEN', 'IN_PROGRESS', 'AWAITING_CUSTOMER', 'RESOLVED', 'CLOSED'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead>
              <tr>
                <th>Ticket #</th>
                <th>Customer</th>
                <th>Order</th>
                <th>Subject</th>
                <th>Assigned To</th>
                <th>Priority</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonRows rows={4} cols={8} />
            ) : rows.length === 0 ? (
              <tbody><tr><td colSpan={8}><EmptyView title="No support tickets" /></td></tr></tbody>
            ) : (
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.ticket_number}</strong>
                      <div style={{ fontSize: 11, color: '#758a82' }}>{new Date(t.updated_at).toLocaleDateString('en-IN')}</div>
                    </td>
                    <td>
                      <div>{t.customer?.full_name || '—'}</div>
                      <div style={{ fontSize: 11.5, color: '#556962' }}>{t.customer?.phone || t.customer?.email || ''}</div>
                    </td>
                    <td>
                      {t.orders?.id ? (
                        <Link to={`/admin/orders/${t.orders.id}`} style={{ color: '#00684f', fontWeight: 600 }}>
                          {t.orders.order_reference}
                        </Link>
                      ) : '—'}
                    </td>
                    <td>
                      <strong>{t.subject}</strong>
                      <div style={{ fontSize: 11.5, color: '#758a82' }}>{(t.support_messages || []).length} message(s)</div>
                    </td>
                    <td>{t.assignee?.full_name || 'Unassigned'}</td>
                    <td style={{ textTransform: 'capitalize' }}>{t.priority}</td>
                    <td><StatusBadge status={t.status} label={t.status} /></td>
                    <td>
                      <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => openTicket(t)}>
                        <MessageSquare size={12} /> Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {selected && (
        <Modal
          title={`${selected.ticket_number} · ${selected.subject}`}
          onClose={() => setSelected(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setSelected(null)}>Cancel</button>
              <button type="submit" form="support-update-form" className="sa-btn" disabled={saving}>
                {saving ? 'Saving...' : 'Save & Send'}
              </button>
            </>
          }
        >
          <div style={{ marginBottom: 14, fontSize: 12.5, color: '#334740', display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            <span>Customer: <strong>{selected.customer?.full_name}</strong> ({selected.customer?.phone || selected.customer?.email})</span>
            {selected.orders?.order_reference && <span>Order: <strong>{selected.orders.order_reference}</strong></span>}
          </div>

          <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14, padding: 10, background: '#f8faf9', borderRadius: 6, border: '1px solid #e2e8e5' }}>
            {(selected.support_messages || []).length === 0 ? (
              <span style={{ fontSize: 12, color: '#758a82' }}>No messages yet.</span>
            ) : (
              selected.support_messages.map((m) => (
                <div
                  key={m.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 6,
                    background: m.is_internal ? '#fff8eb' : '#fff',
                    border: `1px solid ${m.is_internal ? '#f5d08a' : '#e2e8e5'}`,
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ fontSize: 11, color: '#758a82', marginBottom: 3 }}>
                    <strong>{m.sender?.full_name || (m.sender?.user_type === 'employee' ? 'Staff' : 'Customer')}</strong>
                    {m.is_internal && <span className="sa-badge warning" style={{ marginLeft: 6 }}>Internal Note</span>}
                    {' · '}{new Date(m.created_at).toLocaleString('en-IN')}
                  </div>
                  <div>{m.body}</div>
                </div>
              ))
            )}
          </div>

          <form id="support-update-form" onSubmit={saveTicketUpdate} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="sa-form-grid">
              <label className="sa-field">
                Status
                <select className="sa-select" value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                  {['OPEN', 'IN_PROGRESS', 'AWAITING_CUSTOMER', 'RESOLVED', 'CLOSED'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="sa-field">
                Priority
                <select className="sa-select" value={editPriority} onChange={(e) => setEditPriority(e.target.value)}>
                  {['low', 'normal', 'high', 'urgent'].map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="sa-field">
                Assigned Staff
                <select className="sa-select" value={editAssignee} onChange={(e) => setEditAssignee(e.target.value)}>
                  <option value="">Unassigned</option>
                  {staff.map((st) => (
                    <option key={st.id} value={st.id}>{st.full_name}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="sa-field">
              Reply / Internal Note
              <textarea className="sa-textarea" rows={3} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Type a response to the customer or an internal note..." />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
              Internal staff note (hidden from customer)
            </label>
          </form>
        </Modal>
      )}
    </>
  )
}

export function SettingsView() {
  const toast = useToast()
  const [form, setForm] = useState({ key: '', value: '', description: '' })
  const { data: rows = [], loading, error, reload } = useAdminQuery('/api/admin/settings')
  async function save(e) {
    e.preventDefault()
    let val
    try { val = JSON.parse(form.value) } catch { val = form.value }
    try {
      await apiRequest('/api/admin/settings', { method: 'PATCH', body: { ...form, value: val } })
      setForm({ key: '', value: '', description: '' })
      toast.push('Setting updated.')
      reload()
    } catch (err) { toast.push(err.message, 'error') }
  }
  return (
    <>
      <div className="sa-page-head"><div><h1>Business Settings</h1><p>Audited platform configuration stored in PostgreSQL.</p></div></div>
      <div className="sa-card"><form onSubmit={save} className="sa-form-grid">
        <label className="sa-field">Key<input className="sa-input" required value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} /></label>
        <label className="sa-field">Value (JSON/String)<input className="sa-input" required value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></label>
        <label className="sa-field">Description<input className="sa-input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <button type="submit" className="sa-btn">Save Setting</button>
      </form></div>
      <div className="sa-card">
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap"><table className="sa-table"><thead><tr><th>Key</th><th>Value</th><th>Description</th></tr></thead>
          {loading ? <SkeletonRows rows={4} cols={3} /> : (
            <tbody>{(rows || []).map((s) => <tr key={s.key}><td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{s.key}</td><td><code>{JSON.stringify(s.value)}</code></td><td style={{ color: '#556962' }}>{s.description}</td></tr>)}</tbody>
          )}
        </table></div>
      </div>
    </>
  )
}

// SYSTEM: Audit Logs & System Health
export function AuditLogsView() {
  const { data: rows = [], loading, error, reload } = useAdminQuery('/api/admin/audit-logs')
  return (
    <>
      <div className="sa-page-head"><div><h1>Audit Logs</h1><p>Immutable PostgreSQL trail of sensitive administrative changes.</p></div></div>
      <div className="sa-card">
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap"><table className="sa-table"><thead><tr><th>Timestamp (UTC)</th><th>Actor</th><th>Action</th><th>Entity</th></tr></thead>
          {loading ? <SkeletonRows rows={5} cols={4} /> : (
            <tbody>{(rows || []).map((l) => (
              <tr key={l.id}>
                <td style={{ fontSize: 11.5, color: '#556962', whiteSpace: 'nowrap' }}>{new Date(l.created_at).toISOString()}</td>
                <td>{l.actor?.full_name || l.actor_role || 'System'}</td>
                <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{l.action}</td>
                <td style={{ fontSize: 12, color: '#556962' }}>{l.entity_type} · {l.entity_id || '—'}</td>
              </tr>
            ))}</tbody>
          )}
        </table></div>
      </div>
    </>
  )
}

export function SystemHealthView() {
  const { data, loading, error, reload } = useAdminQuery('/api/admin/system-health')
  return (
    <>
      <div className="sa-page-head">
        <div><h1>System Health</h1><p>Live connectivity status for Supabase PostgreSQL, Storage, rate limiting, and integrations.</p></div>
        <button type="button" className="sa-btn sa-btn-secondary" onClick={reload}>Check Now</button>
      </div>
      {error && <ErrorView message={error} onRetry={reload} />}
      {loading ? <div className="sa-card"><p>Running live checks...</p></div> : data && (
        <div className="sa-kpi-grid">
          <div className="sa-kpi"><span className="sa-kpi-label">Database</span><span className="sa-kpi-value" style={{ fontSize: 18 }}>{data.database}</span><span className="sa-kpi-sub">{data.dbLatencyMs} ms latency</span></div>
          <div className="sa-kpi"><span className="sa-kpi-label">Storage Buckets</span><span className="sa-kpi-value" style={{ fontSize: 18 }}>{(data.buckets || []).length}</span><span className="sa-kpi-sub">{(data.buckets || []).map((b) => `${b.name} (${b.public ? 'public' : 'private'})`).join(', ')}</span></div>
          <div className="sa-kpi"><span className="sa-kpi-label">Rate Limiting</span><span className="sa-kpi-value" style={{ fontSize: 18 }}>{data.upstashRateLimitConfigured ? 'Upstash Redis' : 'Postgres RPC'}</span><span className="sa-kpi-sub">{data.turnstileConfigured ? 'Turnstile active' : 'Turnstile optional'}</span></div>
          <div className="sa-kpi"><span className="sa-kpi-label">Payment Mode</span><span className="sa-kpi-value" style={{ fontSize: 18 }}>{data.paymentWebhookConfigured ? 'Gateway + Manual' : 'Manual Only'}</span><span className="sa-kpi-sub">Duplicate payout guard active</span></div>
        </div>
      )}
    </>
  )
}
