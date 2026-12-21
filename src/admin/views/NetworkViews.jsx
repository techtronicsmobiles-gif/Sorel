import { useState } from 'react'
import { Plus, Download } from 'lucide-react'
import { apiRequest, buildApiUrl } from '../../services/api'
import { getAccessToken } from '../../lib/supabase/browser'
import { useAdminQuery, useToast, Modal, SkeletonRows, ErrorView } from '../components/AdminUI'

// ============================================================================
// STATES & DISTRICTS
// ============================================================================
export function DistrictsView() {
  const toast = useToast()
  const [districtForm, setDistrictForm] = useState({ state_id: '', code: '', name: '' })
  const { data, loading, error, reload } = useAdminQuery('/api/admin/locations')

  async function addDistrict(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/locations', { method: 'POST', body: { resource: 'districts', payload: { ...districtForm, is_active: true } } })
      setDistrictForm({ state_id: '', code: '', name: '' })
      toast.push('District added.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function toggleDistrict(d) {
    try {
      await apiRequest('/api/admin/locations', { method: 'PATCH', body: { resource: 'districts', id: d.id, payload: { is_active: !d.is_active } } })
      toast.push(`${d.name} ${d.is_active ? 'disabled' : 'enabled'}.`)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div><h1>States &amp; Districts</h1><p>Control active operating districts dynamically (no code changes needed).</p></div>
      </div>
      {error && <ErrorView message={error} onRetry={reload} />}
      <div className="sa-card">
        <div className="sa-card-head"><h2>Add District</h2></div>
        <form onSubmit={addDistrict} className="sa-form-grid">
          <label className="sa-field">State
            <select className="sa-select" required value={districtForm.state_id} onChange={(e) => setDistrictForm({ ...districtForm, state_id: e.target.value })}>
              <option value="">Select State</option>
              {(data?.states || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="sa-field">Code<input className="sa-input" required placeholder="e.g. MDU" value={districtForm.code} onChange={(e) => setDistrictForm({ ...districtForm, code: e.target.value.toUpperCase() })} /></label>
          <label className="sa-field">District Name<input className="sa-input" required placeholder="e.g. Madurai" value={districtForm.name} onChange={(e) => setDistrictForm({ ...districtForm, name: e.target.value })} /></label>
          <button type="submit" className="sa-btn"><Plus size={14} /> Add District</button>
        </form>
      </div>
      <div className="sa-card">
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>State</th><th>Code</th><th>District</th><th>Status</th><th>Action</th></tr></thead>
            {loading ? <SkeletonRows rows={4} cols={5} /> : (
              <tbody>
                {(data?.districts || []).map((d) => (
                  <tr key={d.id}>
                    <td>{d.states?.name || 'Tamil Nadu'}</td>
                    <td style={{ fontFamily: 'monospace' }}>{d.code}</td>
                    <td><strong>{d.name}</strong></td>
                    <td><span className={`sa-badge ${d.is_active ? 'success' : 'neutral'}`}>{d.is_active ? 'Active' : 'Disabled'}</span></td>
                    <td><button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => toggleDistrict(d)}>{d.is_active ? 'Disable District' : 'Enable District'}</button></td>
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

// ============================================================================
// CITIES & TOWNS
// ============================================================================
export function CitiesView() {
  const toast = useToast()
  const [form, setForm] = useState({ district_id: '', name: '' })
  const { data, loading, error, reload } = useAdminQuery('/api/admin/locations')

  async function addCity(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/locations', { method: 'POST', body: { resource: 'cities', payload: { ...form, is_active: true } } })
      setForm({ district_id: '', name: '' })
      toast.push('City added.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function toggleCity(c) {
    try {
      await apiRequest('/api/admin/locations', { method: 'PATCH', body: { resource: 'cities', id: c.id, payload: { is_active: !c.is_active } } })
      toast.push(`${c.name} ${c.is_active ? 'paused' : 'activated'}.`)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head"><div><h1>Cities &amp; Towns</h1><p>Manage serviceable cities and towns under each district.</p></div></div>
      {error && <ErrorView message={error} onRetry={reload} />}
      <div className="sa-card">
        <form onSubmit={addCity} className="sa-form-grid">
          <label className="sa-field">District
            <select className="sa-select" required value={form.district_id} onChange={(e) => setForm({ ...form, district_id: e.target.value })}>
              <option value="">Select District</option>
              {(data?.districts || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <label className="sa-field">City / Town Name<input className="sa-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <button type="submit" className="sa-btn"><Plus size={14} /> Add City</button>
        </form>
      </div>
      <div className="sa-card">
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>District</th><th>City / Town</th><th>Status</th><th>Action</th></tr></thead>
            {loading ? <SkeletonRows rows={6} cols={4} /> : (
              <tbody>
                {(data?.cities || []).map((c) => (
                  <tr key={c.id}>
                    <td>{c.districts?.name}</td>
                    <td><strong>{c.name}</strong></td>
                    <td><span className={`sa-badge ${c.is_active ? 'success' : 'neutral'}`}>{c.is_active ? 'Active' : 'Paused'}</span></td>
                    <td><button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => toggleCity(c)}>{c.is_active ? 'Pause' : 'Activate'}</button></td>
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

// ============================================================================
// PINCODES (6-digit validation, bulk CSV import, bulk toggle, export)
// ============================================================================
export function PincodesView() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [districtFilter, setDistrictFilter] = useState('')
  const [form, setForm] = useState({ district_id: '', city_id: '', code: '', area_name: '' })
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkCsv, setBulkCsv] = useState('')
  const { data, loading, error, reload } = useAdminQuery('/api/admin/locations')

  const citiesForForm = (data?.cities || []).filter((c) => c.district_id === form.district_id)
  const filteredPins = (data?.pincodes || []).filter((p) => {
    const matchSearch = !search || p.code.includes(search) || (p.area_name || '').toLowerCase().includes(search.toLowerCase())
    const matchDist = !districtFilter || p.district_id === districtFilter
    return matchSearch && matchDist
  })

  async function addPincode(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/locations', { method: 'POST', body: { resource: 'pincodes', payload: { ...form, is_serviceable: true } } })
      setForm({ district_id: '', city_id: '', code: '', area_name: '' })
      toast.push('Pincode added.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function togglePin(p) {
    try {
      await apiRequest('/api/admin/locations', { method: 'PATCH', body: { resource: 'pincodes', id: p.id, payload: { is_serviceable: !p.is_serviceable } } })
      toast.push(`Pincode ${p.code} ${p.is_serviceable ? 'disabled' : 'enabled'}.`)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function importCsv(e) {
    e.preventDefault()
    const rows = bulkCsv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
      const [code, area_name, city_id, district_id] = line.split(',').map((s) => s.trim())
      return { code, area_name, city_id, district_id, is_serviceable: true }
    })
    try {
      const r = await apiRequest('/api/admin/locations', { method: 'POST', body: { resource: 'bulk_pincodes', rows } })
      toast.push(`Imported ${r.imported} pincode(s). Skipped: ${r.skipped.length}.`)
      setBulkOpen(false)
      setBulkCsv('')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function exportPins() {
    const token = await getAccessToken()
    const res = await fetch(buildApiUrl('/api/admin/export?type=pincodes'), { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'sorel-pincodes.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <div className="sa-page-head">
        <div><h1>Pincodes &amp; Serviceability</h1><p>Disabling a pincode immediately blocks new bookings for that area on the server.</p></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="sa-btn sa-btn-secondary" onClick={exportPins}><Download size={14} /> Export CSV</button>
          <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setBulkOpen(true)}>Bulk CSV Import</button>
        </div>
      </div>
      {error && <ErrorView message={error} onRetry={reload} />}
      <div className="sa-card">
        <form onSubmit={addPincode} className="sa-form-grid">
          <label className="sa-field">District
            <select className="sa-select" required value={form.district_id} onChange={(e) => setForm({ ...form, district_id: e.target.value, city_id: '' })}>
              <option value="">Select District</option>
              {(data?.districts || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <label className="sa-field">City
            <select className="sa-select" required disabled={!form.district_id} value={form.city_id} onChange={(e) => setForm({ ...form, city_id: e.target.value })}>
              <option value="">Select City</option>
              {citiesForForm.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="sa-field">6-Digit Pincode<input className="sa-input" required maxLength={6} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '') })} /></label>
          <label className="sa-field">Area / Post Office<input className="sa-input" required value={form.area_name} onChange={(e) => setForm({ ...form, area_name: e.target.value })} /></label>
          <button type="submit" className="sa-btn"><Plus size={14} /> Add Pincode</button>
        </form>
      </div>

      <div className="sa-card">
        <div className="sa-toolbar">
          <input className="sa-input" style={{ maxWidth: 240 }} placeholder="Search pincode or area..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="sa-select" style={{ width: 'auto' }} value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
            <option value="">All Districts</option>
            {(data?.districts || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Pincode</th><th>Area</th><th>City</th><th>District</th><th>Status</th><th>Action</th></tr></thead>
            {loading ? <SkeletonRows rows={6} cols={6} /> : (
              <tbody>
                {filteredPins.map((p) => (
                  <tr key={p.id}>
                    <td style={{ fontFamily: 'monospace', fontWeight: 700, color: '#073b31' }}>{p.code}</td>
                    <td>{p.area_name}</td>
                    <td>{p.cities?.name}</td>
                    <td>{p.districts?.name}</td>
                    <td><span className={`sa-badge ${p.is_serviceable ? 'success' : 'danger'}`}>{p.is_serviceable ? 'Serviceable' : 'Disabled'}</span></td>
                    <td><button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => togglePin(p)}>{p.is_serviceable ? 'Disable' : 'Enable'}</button></td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {bulkOpen && (
        <Modal title="Bulk Import Pincodes (CSV)" onClose={() => setBulkOpen(false)} footer={<><button type="button" className="sa-btn sa-btn-secondary" onClick={() => setBulkOpen(false)}>Cancel</button><button type="submit" form="pin-csv" className="sa-btn">Import</button></>}>
          <form id="pin-csv" onSubmit={importCsv} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#556962' }}>Format: <code>code,area_name,city_id,district_id</code> (one per line).</p>
            <textarea className="sa-textarea" rows={6} required value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} />
          </form>
        </Modal>
      )}
    </>
  )
}

// ============================================================================
// PICKUP SLOTS
// ============================================================================
export function SlotsView() {
  const toast = useToast()
  const [form, setForm] = useState({ label: '', start_time: '10:00', end_time: '13:00', max_bookings: 12 })
  const { data, loading, error, reload } = useAdminQuery('/api/admin/locations')

  async function addSlot(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/locations', { method: 'POST', body: { resource: 'slots', payload: { ...form, max_bookings: Number(form.max_bookings), is_active: true } } })
      setForm({ label: '', start_time: '10:00', end_time: '13:00', max_bookings: 12 })
      toast.push('Pickup slot created.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function toggleSlot(s) {
    try {
      await apiRequest('/api/admin/locations', { method: 'PATCH', body: { resource: 'slots', id: s.id, payload: { is_active: !s.is_active } } })
      toast.push(`Slot ${s.is_active ? 'disabled' : 'enabled'}.`)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head"><div><h1>Pickup Slots</h1><p>Configure available pickup time windows and daily capacity.</p></div></div>
      {error && <ErrorView message={error} onRetry={reload} />}
      <div className="sa-card">
        <form onSubmit={addSlot} className="sa-form-grid">
          <label className="sa-field">Label<input className="sa-input" required placeholder="09:00 AM - 12:00 PM" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></label>
          <label className="sa-field">Start<input className="sa-input" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></label>
          <label className="sa-field">End<input className="sa-input" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></label>
          <label className="sa-field">Daily Capacity<input className="sa-input" type="number" min={1} value={form.max_bookings} onChange={(e) => setForm({ ...form, max_bookings: e.target.value })} /></label>
          <button type="submit" className="sa-btn"><Plus size={14} /> Add Slot</button>
        </form>
      </div>
      <div className="sa-card">
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Label</th><th>Start</th><th>End</th><th>Capacity</th><th>Status</th><th>Action</th></tr></thead>
            {loading ? <SkeletonRows rows={3} cols={6} /> : (
              <tbody>
                {(data?.slots || []).map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.label}</strong></td>
                    <td>{s.start_time}</td>
                    <td>{s.end_time}</td>
                    <td>{s.max_bookings}</td>
                    <td><span className={`sa-badge ${s.is_active ? 'success' : 'neutral'}`}>{s.is_active ? 'Active' : 'Inactive'}</span></td>
                    <td><button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => toggleSlot(s)}>{s.is_active ? 'Disable' : 'Enable'}</button></td>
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
