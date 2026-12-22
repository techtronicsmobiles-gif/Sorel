import { useState } from 'react'
import { Plus, Copy, Archive, Edit2, Download } from 'lucide-react'
import { apiRequest } from '../../services/api'
import { formatINR } from '../../lib/pricing'
import {
  useAdminQuery,
  useToast,
  Modal,
  ConfirmDialog,
  ImageUploader,
  SkeletonRows,
  EmptyView,
  ErrorView,
} from '../components/AdminUI'

// ============================================================================
// BRANDS (All 15 seeded + logo upload + add/edit/toggle/archive)
// ============================================================================
export function BrandsView() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState(null)
  const [archiveTarget, setArchiveTarget] = useState(null)
  const { data: brands = [], loading, error, reload } = useAdminQuery(`/api/admin/brands${search ? `?search=${encodeURIComponent(search)}` : ''}`)

  async function saveBrand(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/brands', {
        method: modal.id ? 'PATCH' : 'POST',
        body: modal,
      })
      toast.push(modal.id ? 'Brand updated.' : 'Brand created.')
      setModal(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function toggleBrand(b) {
    try {
      await apiRequest('/api/admin/brands', { method: 'PATCH', body: { id: b.id, is_active: !b.is_active } })
      toast.push(`${b.name} ${b.is_active ? 'deactivated' : 'activated'}.`)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function confirmArchive() {
    try {
      await apiRequest(`/api/admin/brands?id=${archiveTarget.id}`, { method: 'DELETE' })
      toast.push(`${archiveTarget.name} archived.`)
      setArchiveTarget(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Brands</h1>
          <p>Manage smartphone brands, logos, ordering, and visibility ({brands?.length || 0} active records).</p>
        </div>
        <button type="button" className="sa-btn" onClick={() => setModal({ name: '', slug: '', logo_url: '', display_order: 100, is_active: true })}>
          <Plus size={14} /> Add Brand
        </button>
      </div>

      <div className="sa-card">
        <div className="sa-toolbar">
          <input className="sa-input" style={{ maxWidth: 280 }} placeholder="Search brands..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Logo</th><th>Brand</th><th>Slug</th><th>Models</th><th>Order</th><th>Status</th><th>Actions</th></tr></thead>
            {loading ? <SkeletonRows rows={6} cols={7} /> : (brands || []).length === 0 ? (
              <tbody><tr><td colSpan={7}><EmptyView title="No brands found" /></td></tr></tbody>
            ) : (
              <tbody>
                {(brands || []).map((b) => (
                  <tr key={b.id}>
                    <td>{b.logo_url ? <img src={b.logo_url} alt={b.name} className="sa-thumb" /> : <div className="sa-thumb" />}</td>
                    <td><strong>{b.name}</strong></td>
                    <td style={{ fontFamily: 'monospace', fontSize: 12, color: '#556962' }}>{b.slug}</td>
                    <td>{b.active_model_count}/{b.model_count}</td>
                    <td>{b.display_order}</td>
                    <td><span className={`sa-badge ${b.is_active ? 'success' : 'neutral'}`}>{b.is_active ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => setModal({ ...b })}><Edit2 size={12} /> Edit</button>
                        <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => toggleBrand(b)}>{b.is_active ? 'Disable' : 'Enable'}</button>
                        <button type="button" className="sa-btn sa-btn-ghost sa-btn-sm" onClick={() => setArchiveTarget(b)} title="Archive"><Archive size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {modal && (
        <Modal
          title={modal.id ? `Edit ${modal.name}` : 'Add Brand'}
          onClose={() => setModal(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" form="brand-form" className="sa-btn">Save Brand</button>
            </>
          }
        >
          <form id="brand-form" onSubmit={saveBrand} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sa-field">Brand Name<input className="sa-input" required value={modal.name} onChange={(e) => setModal({ ...modal, name: e.target.value, ...(!modal.id ? { slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-') } : {}) })} /></label>
            <label className="sa-field">URL Slug<input className="sa-input" required value={modal.slug} onChange={(e) => setModal({ ...modal, slug: e.target.value })} /></label>
            <label className="sa-field">Display Order<input className="sa-input" type="number" value={modal.display_order ?? 100} onChange={(e) => setModal({ ...modal, display_order: e.target.value })} /></label>
            <ImageUploader label="Brand Logo" folder="brands" value={modal.logo_url} onChange={(url) => setModal({ ...modal, logo_url: url })} />
          </form>
        </Modal>
      )}

      {archiveTarget && (
        <ConfirmDialog
          title={`Archive ${archiveTarget.name}?`}
          message="Archived brands are hidden from the customer website while preserving historical bookings."
          confirmLabel="Archive Brand"
          onConfirm={confirmArchive}
          onCancel={() => setArchiveTarget(null)}
        />
      )}
    </>
  )
}

// ============================================================================
// MOBILE SERIES (Brand -> Series -> Model)
// ============================================================================
export function SeriesView() {
  const toast = useToast()
  const [modal, setModal] = useState(null)
  const { data: brands = [] } = useAdminQuery('/api/admin/brands')
  const { data, loading, error, reload } = useAdminQuery('/api/admin/series')
  const items = data?.items || []

  async function saveSeries(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/series', { method: modal.id ? 'PATCH' : 'POST', body: modal })
      toast.push('Mobile series saved.')
      setModal(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Mobile Series</h1>
          <p>Organize smartphone models into series (e.g., iPhone 16 Series, Galaxy S Series).</p>
        </div>
        <button type="button" className="sa-btn" onClick={() => setModal({ brand_id: '', name: '', description: '', image_url: '', display_order: 100 })}>
          <Plus size={14} /> Add Series
        </button>
      </div>

      {data && !data.normalizedTable && (
        <div className="sa-alert info">
          <span>Series are currently grouped live from your seeded models. Apply <code>supabase/migrations/0007_series_catalogue_and_booking_sync.sql</code> in Supabase SQL Editor to enable full normalized series records.</span>
        </div>
      )}

      <div className="sa-card">
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Brand</th><th>Series Name</th><th>Slug</th><th>Models</th><th>Status</th><th>Action</th></tr></thead>
            {loading ? <SkeletonRows rows={5} cols={6} /> : (
              <tbody>
                {items.map((s) => (
                  <tr key={s.id}>
                    <td>{s.brands?.name}</td>
                    <td><strong>{s.name}</strong></td>
                    <td style={{ fontFamily: 'monospace', fontSize: 12, color: '#556962' }}>{s.slug}</td>
                    <td>{s.model_count}</td>
                    <td><span className={`sa-badge ${s.is_active ? 'success' : 'neutral'}`}>{s.is_active ? 'Active' : 'Inactive'}</span></td>
                    <td><button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => setModal({ ...s })}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {modal && (
        <Modal
          title={modal.id ? `Edit ${modal.name}` : 'Add Mobile Series'}
          onClose={() => setModal(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" form="series-form" className="sa-btn">Save Series</button>
            </>
          }
        >
          <form id="series-form" onSubmit={saveSeries} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sa-field">Brand
              <select className="sa-select" required value={modal.brand_id || ''} onChange={(e) => setModal({ ...modal, brand_id: e.target.value })}>
                <option value="">Select Brand</option>
                {(brands || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="sa-field">Series Name<input className="sa-input" required value={modal.name} onChange={(e) => setModal({ ...modal, name: e.target.value })} placeholder="e.g. iPhone 16 Series" /></label>
            <label className="sa-field">Description<textarea className="sa-textarea" value={modal.description || ''} onChange={(e) => setModal({ ...modal, description: e.target.value })} /></label>
            <ImageUploader label="Series Image (Optional)" folder="series" value={modal.image_url} onChange={(url) => setModal({ ...modal, image_url: url })} />
          </form>
        </Modal>
      )}
    </>
  )
}

// ============================================================================
// MOBILE MODELS (All 37 seeded + image upload + duplicate + archive)
// ============================================================================
export function ModelsView() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [brandId, setBrandId] = useState('')
  const [modal, setModal] = useState(null)
  const [archiveTarget, setArchiveTarget] = useState(null)
  const { data: brands = [] } = useAdminQuery('/api/admin/brands')

  const qs = new URLSearchParams()
  if (search) qs.set('search', search)
  if (brandId) qs.set('brandId', brandId)
  const { data: models = [], loading, error, reload } = useAdminQuery(`/api/admin/models?${qs}`)

  async function saveModel(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/models', { method: modal.id ? 'PATCH' : 'POST', body: modal })
      toast.push(modal.id ? 'Model updated.' : 'Model created.')
      setModal(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function duplicateModel(m) {
    try {
      await apiRequest('/api/admin/models', { method: 'POST', body: { action: 'duplicate', sourceId: m.id, name: `${m.name} Copy` } })
      toast.push(`Duplicated ${m.name}.`)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function confirmArchive() {
    try {
      await apiRequest(`/api/admin/models?id=${archiveTarget.id}`, { method: 'DELETE' })
      toast.push(`${archiveTarget.name} archived.`)
      setArchiveTarget(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Mobile Models</h1>
          <p>Edit existing smartphone models, upload approved images, duplicate, or archive ({models?.length || 0} records).</p>
        </div>
        <button type="button" className="sa-btn" onClick={() => setModal({ brand_id: '', name: '', slug: '', series: '', release_year: '', image_url: '', has_face_id: false, has_fingerprint: true, is_popular: false, is_active: true })}>
          <Plus size={14} /> Add Model
        </button>
      </div>

      <div className="sa-card">
        <div className="sa-toolbar">
          <input className="sa-input" style={{ maxWidth: 260 }} placeholder="Search models..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="sa-select" style={{ width: 'auto' }} value={brandId} onChange={(e) => setBrandId(e.target.value)}>
            <option value="">All Brands</option>
            {(brands || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>Image</th><th>Model</th><th>Brand</th><th>Series</th><th>Variants</th><th>Up To</th><th>Status</th><th>Actions</th></tr></thead>
            {loading ? <SkeletonRows rows={8} cols={8} /> : (
              <tbody>
                {(models || []).map((m) => (
                  <tr key={m.id}>
                    <td>{m.image_url ? <img src={m.image_url} alt={m.name} className="sa-thumb" /> : <div className="sa-thumb" />}</td>
                    <td><strong>{m.name}</strong>{m.is_popular && <span className="sa-badge info" style={{ marginLeft: 6 }}>Popular</span>}</td>
                    <td>{m.brands?.name}</td>
                    <td>{m.series || '—'}</td>
                    <td>{m.variant_count}</td>
                    <td>{m.max_base_price ? formatINR(m.max_base_price) : '—'}</td>
                    <td><span className={`sa-badge ${m.is_active ? 'success' : 'neutral'}`}>{m.is_active ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => setModal({ ...m })}><Edit2 size={12} /> Edit</button>
                        <button type="button" className="sa-btn sa-btn-ghost sa-btn-sm" onClick={() => duplicateModel(m)} title="Duplicate"><Copy size={13} /></button>
                        <button type="button" className="sa-btn sa-btn-ghost sa-btn-sm" onClick={() => setArchiveTarget(m)} title="Archive"><Archive size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {modal && (
        <Modal
          title={modal.id ? `Edit ${modal.name}` : 'Add Mobile Model'}
          onClose={() => setModal(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" form="model-form" className="sa-btn">Save Model</button>
            </>
          }
        >
          <form id="model-form" onSubmit={saveModel} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="sa-form-grid">
              <label className="sa-field">Brand
                <select className="sa-select" required value={modal.brand_id || ''} onChange={(e) => setModal({ ...modal, brand_id: e.target.value })}>
                  <option value="">Select Brand</option>
                  {(brands || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              <label className="sa-field">Series<input className="sa-input" value={modal.series || ''} onChange={(e) => setModal({ ...modal, series: e.target.value })} placeholder="e.g. iPhone 16 Series" /></label>
            </div>
            <div className="sa-form-grid">
              <label className="sa-field">Model Name<input className="sa-input" required value={modal.name} onChange={(e) => setModal({ ...modal, name: e.target.value, ...(!modal.id ? { slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-') } : {}) })} /></label>
              <label className="sa-field">Slug<input className="sa-input" required value={modal.slug} onChange={(e) => setModal({ ...modal, slug: e.target.value })} /></label>
              <label className="sa-field">Release Year<input className="sa-input" type="number" value={modal.release_year || ''} onChange={(e) => setModal({ ...modal, release_year: e.target.value })} /></label>
            </div>
            <ImageUploader label="Device Image" folder="models" value={modal.image_url} onChange={(url) => setModal({ ...modal, image_url: url })} />
            <div style={{ display: 'flex', gap: 16, fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={Boolean(modal.is_popular)} onChange={(e) => setModal({ ...modal, is_popular: e.target.checked })} /> Popular</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={modal.is_active !== false} onChange={(e) => setModal({ ...modal, is_active: e.target.checked })} /> Active</label>
            </div>
          </form>
        </Modal>
      )}

      {archiveTarget && (
        <ConfirmDialog
          title={`Archive ${archiveTarget.name}?`}
          message="Archived models are hidden from customers without affecting historical bookings."
          confirmLabel="Archive Model"
          onConfirm={confirmArchive}
          onCancel={() => setArchiveTarget(null)}
        />
      )}
    </>
  )
}

// ============================================================================
// DEVICE VARIANTS (All 91 seeded + bulk price update + CSV)
// ============================================================================
export function VariantsView() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [brandId, setBrandId] = useState('')
  const [modal, setModal] = useState(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkCsv, setBulkCsv] = useState('')
  const { data: brands = [] } = useAdminQuery('/api/admin/brands')
  const { data: models = [] } = useAdminQuery('/api/admin/models')

  const qs = new URLSearchParams()
  if (search) qs.set('search', search)
  if (brandId) qs.set('brandId', brandId)
  const { data: variants = [], loading, error, reload } = useAdminQuery(`/api/admin/variants?${qs}`)

  async function saveVariant(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/variants', { method: modal.id ? 'PATCH' : 'POST', body: modal })
      toast.push('Variant saved.')
      setModal(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function submitBulkCsv(e) {
    e.preventDefault()
    const updates = bulkCsv
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [sku, base_price, min_price] = line.split(',').map((s) => s.trim())
        return { sku, base_price: Number(base_price), ...(min_price ? { min_price: Number(min_price) } : {}) }
      })
      .filter((u) => u.sku && Number.isFinite(u.base_price))
    try {
      const r = await apiRequest('/api/admin/variants', { method: 'POST', body: { action: 'bulk_price', updates } })
      toast.push(`Updated prices for ${r.updated} variants.`)
      setBulkOpen(false)
      setBulkCsv('')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Device Variants</h1>
          <p>Manage RAM, storage, base purchase prices, and floor prices ({variants?.length || 0} variants).</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setBulkOpen(true)}><Download size={14} /> Bulk Update Prices (CSV)</button>
          <button type="button" className="sa-btn" onClick={() => setModal({ model_id: '', sku: '', ram_gb: '', storage_gb: 128, label: '', base_price: 20000, min_price: 2000, is_active: true })}>
            <Plus size={14} /> Add Variant
          </button>
        </div>
      </div>

      <div className="sa-card">
        <div className="sa-toolbar">
          <input className="sa-input" style={{ maxWidth: 260 }} placeholder="Search SKU or label..." value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="sa-select" style={{ width: 'auto' }} value={brandId} onChange={(e) => setBrandId(e.target.value)}>
            <option value="">All Brands</option>
            {(brands || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        {error && <ErrorView message={error} onRetry={reload} />}
        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead><tr><th>SKU</th><th>Brand / Model</th><th>Config</th><th>Base Price</th><th>Min Price</th><th>Status</th><th>Action</th></tr></thead>
            {loading ? <SkeletonRows rows={8} cols={7} /> : (
              <tbody>
                {(variants || []).map((v) => (
                  <tr key={v.id}>
                    <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{v.sku}</td>
                    <td><strong>{v.device_models?.brands?.name} {v.device_models?.name}</strong></td>
                    <td>{v.label}</td>
                    <td><strong style={{ color: '#00684f' }}>{formatINR(v.base_price)}</strong></td>
                    <td>{formatINR(v.min_price)}</td>
                    <td><span className={`sa-badge ${v.is_active ? 'success' : 'neutral'}`}>{v.is_active ? 'Active' : 'Inactive'}</span></td>
                    <td><button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => setModal({ ...v })}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
      </div>

      {modal && (
        <Modal
          title={modal.id ? `Edit ${modal.sku}` : 'Add Variant'}
          onClose={() => setModal(null)}
          footer={<><button type="button" className="sa-btn sa-btn-secondary" onClick={() => setModal(null)}>Cancel</button><button type="submit" form="var-form" className="sa-btn">Save Variant</button></>}
        >
          <form id="var-form" onSubmit={saveVariant} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sa-field">Model
              <select className="sa-select" required value={modal.model_id || ''} onChange={(e) => setModal({ ...modal, model_id: e.target.value })}>
                <option value="">Select Model</option>
                {(models || []).map((m) => <option key={m.id} value={m.id}>{m.brands?.name} {m.name}</option>)}
              </select>
            </label>
            <div className="sa-form-grid">
              <label className="sa-field">SKU<input className="sa-input" required value={modal.sku} onChange={(e) => setModal({ ...modal, sku: e.target.value.toUpperCase() })} /></label>
              <label className="sa-field">RAM (GB)<input className="sa-input" type="number" value={modal.ram_gb || ''} onChange={(e) => setModal({ ...modal, ram_gb: e.target.value })} /></label>
              <label className="sa-field">Storage (GB)<input className="sa-input" type="number" required value={modal.storage_gb} onChange={(e) => setModal({ ...modal, storage_gb: e.target.value })} /></label>
            </div>
            <div className="sa-form-grid">
              <label className="sa-field">Base Price (INR)<input className="sa-input" type="number" required value={modal.base_price} onChange={(e) => setModal({ ...modal, base_price: e.target.value })} /></label>
              <label className="sa-field">Min Price (INR)<input className="sa-input" type="number" required value={modal.min_price} onChange={(e) => setModal({ ...modal, min_price: e.target.value })} /></label>
            </div>
            <label className="sa-field">Display Label<input className="sa-input" value={modal.label} onChange={(e) => setModal({ ...modal, label: e.target.value })} placeholder="e.g. 8 GB RAM / 256 GB" /></label>
          </form>
        </Modal>
      )}

      {bulkOpen && (
        <Modal
          title="Bulk Update Variant Prices (CSV)"
          onClose={() => setBulkOpen(false)}
          footer={<><button type="button" className="sa-btn sa-btn-secondary" onClick={() => setBulkOpen(false)}>Cancel</button><button type="submit" form="bulk-var-form" className="sa-btn">Apply Updates</button></>}
        >
          <form id="bulk-var-form" onSubmit={submitBulkCsv} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#556962' }}>Format: <code>SKU,base_price,min_price</code> (one per line). Example: <code>IPHONE-16-128,34000,5000</code></p>
            <textarea className="sa-textarea" rows={6} required value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} placeholder="IPHONE-16-128,34000,5000" />
          </form>
        </Modal>
      )}
    </>
  )
}

// ============================================================================
// ASSESSMENT QUESTIONS & OPTIONS
// ============================================================================
export function QuestionsView() {
  const toast = useToast()
  const [modal, setModal] = useState(null)
  const [optionModal, setOptionModal] = useState(null)
  const [saving, setSaving] = useState(false)
  const { data: questions = [], loading, error, reload } = useAdminQuery('/api/admin/questions')

  async function saveQuestion(e) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      if (modal.id) {
        await apiRequest('/api/admin/questions', {
          method: 'PATCH',
          body: {
            id: modal.id,
            payload: {
              category: modal.category,
              question_text: modal.question_text,
              help_text: modal.help_text || '',
              display_order: Number(modal.display_order ?? 150),
              is_required: modal.is_required !== false,
            },
          },
        })
        toast.push('Question updated.')
      } else {
        await apiRequest('/api/admin/questions', { method: 'POST', body: modal })
        toast.push('Question created. Add at least one active option so it appears on the customer assessment flow.')
      }
      setModal(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  async function toggleQuestion(q) {
    try {
      await apiRequest('/api/admin/questions', {
        method: 'PATCH',
        body: { id: q.id, payload: { is_active: !q.is_active } },
      })
      toast.push(`Question ${q.is_active ? 'deactivated' : 'activated'}.`)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function saveOption(e) {
    e.preventDefault()
    if (saving || !optionModal) return
    setSaving(true)
    try {
      await apiRequest('/api/admin/questions', {
        method: 'POST',
        body: {
          resource: 'option',
          question_id: optionModal.question_id,
          label: optionModal.label,
          deduction_type: optionModal.deduction_type,
          deduction_value: Number(optionModal.deduction_value || 0),
          display_order: Number(optionModal.display_order ?? 100),
        },
      })
      toast.push('Option added to assessment question.')
      setOptionModal(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  async function toggleOption(opt) {
    try {
      await apiRequest('/api/admin/questions', {
        method: 'PATCH',
        body: { resource: 'option', id: opt.id, payload: { is_active: !opt.is_active } },
      })
      toast.push(`Option ${opt.is_active ? 'disabled' : 'enabled'}.`)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Assessment Questions</h1>
          <p>Manage dynamic condition questions and option deductions. Active custom questions with options appear automatically on the customer sell flow.</p>
        </div>
        <button
          type="button"
          className="sa-btn"
          onClick={() => setModal({ code: '', category: 'display', question_text: '', help_text: '', display_order: 150, is_required: true })}
        >
          <Plus size={14} /> Add Question
        </button>
      </div>
      {error && <ErrorView message={error} onRetry={reload} />}
      {loading ? <div className="sa-card"><p>Loading questions...</p></div> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {(questions || []).map((q) => (
            <div className="sa-card" key={q.id}>
              <div className="sa-card-head" style={{ flexWrap: 'wrap' }}>
                <div>
                  <span className="sa-badge info">{q.category}</span>{' '}
                  <strong style={{ marginLeft: 6 }}>{q.question_text}</strong>
                  <div style={{ fontSize: 11.5, color: '#52665f', marginTop: 3 }}>
                    Code: <code>{q.code}</code>{q.help_text ? ` · ${q.help_text}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className={`sa-badge ${q.is_active ? 'success' : 'neutral'}`}>{q.is_active ? 'Active' : 'Inactive'}</span>
                  <button
                    type="button"
                    className="sa-btn sa-btn-secondary sa-btn-sm"
                    onClick={() =>
                      setOptionModal({
                        question_id: q.id,
                        question_text: q.question_text,
                        label: '',
                        deduction_type: 'percentage',
                        deduction_value: 0,
                        display_order: ((q.assessment_options || []).length + 1) * 10,
                      })
                    }
                  >
                    <Plus size={12} /> Option
                  </button>
                  <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => setModal({ ...q })}>
                    Edit
                  </button>
                  <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => toggleQuestion(q)}>
                    {q.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {(q.assessment_options || []).length === 0 ? (
                  <span style={{ fontSize: 12, color: '#52665f' }}>No options yet — add options so customers can select an answer.</span>
                ) : (
                  (q.assessment_options || []).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleOption(opt)}
                      title="Click to toggle option active/inactive"
                      className={`sa-badge ${opt.is_active !== false ? 'neutral' : 'danger'}`}
                      style={{ cursor: 'pointer', opacity: opt.is_active !== false ? 1 : 0.65 }}
                    >
                      {opt.label} ({opt.deduction_type === 'percentage' ? `-${opt.deduction_value}%` : `-₹${opt.deduction_value}`})
                      {opt.is_active === false ? ' · Off' : ''}
                    </button>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {modal && (
        <Modal
          title={modal.id ? 'Edit Assessment Question' : 'Add Assessment Question'}
          onClose={() => setModal(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" form="q-form" className="sa-btn" disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>
            </>
          }
        >
          <form id="q-form" onSubmit={saveQuestion} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sa-field">Category
              <select className="sa-select" value={modal.category} onChange={(e) => setModal({ ...modal, category: e.target.value })}>
                {['display', 'touchscreen', 'body', 'battery', 'camera', 'audio', 'charging', 'buttons', 'connectivity', 'biometrics', 'repair_history', 'water_damage', 'accessories'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="sa-field">Question Text<input className="sa-input" required value={modal.question_text} onChange={(e) => setModal({ ...modal, question_text: e.target.value })} /></label>
            <label className="sa-field">Help Text<input className="sa-input" value={modal.help_text || ''} onChange={(e) => setModal({ ...modal, help_text: e.target.value })} /></label>
            <label className="sa-field">Display Order<input className="sa-input" type="number" value={modal.display_order ?? 150} onChange={(e) => setModal({ ...modal, display_order: e.target.value })} /></label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={modal.is_required !== false} onChange={(e) => setModal({ ...modal, is_required: e.target.checked })} />
              Required on customer assessment
            </label>
          </form>
        </Modal>
      )}
      {optionModal && (
        <Modal
          title={`Add Option · ${optionModal.question_text}`}
          onClose={() => setOptionModal(null)}
          footer={
            <>
              <button type="button" className="sa-btn sa-btn-secondary" onClick={() => setOptionModal(null)}>Cancel</button>
              <button type="submit" form="opt-form" className="sa-btn" disabled={saving}>{saving ? 'Saving...' : 'Add Option'}</button>
            </>
          }
        >
          <form id="opt-form" onSubmit={saveOption} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="sa-field">Option Label<input className="sa-input" required placeholder="e.g. Under official warranty" value={optionModal.label} onChange={(e) => setOptionModal({ ...optionModal, label: e.target.value })} /></label>
            <div className="sa-form-grid">
              <label className="sa-field">Deduction Type
                <select className="sa-select" value={optionModal.deduction_type} onChange={(e) => setOptionModal({ ...optionModal, deduction_type: e.target.value })}>
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed Amount (INR)</option>
                </select>
              </label>
              <label className="sa-field">Deduction Value<input className="sa-input" type="number" min={0} required value={optionModal.deduction_value} onChange={(e) => setOptionModal({ ...optionModal, deduction_value: e.target.value })} /></label>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}

// ============================================================================
// PRICING ENGINE (Versions, Rules, Sample Valuation Preview)
// ============================================================================
export function PricingView() {
  const toast = useToast()
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [previewVarId, setPreviewVarId] = useState('')
  const [previewResult, setPreviewResult] = useState(null)
  const { data, loading, error, reload } = useAdminQuery('/api/admin/pricing')
  const { data: variants = [] } = useAdminQuery('/api/admin/variants')

  async function createVersion(e) {
    e.preventDefault()
    try {
      await apiRequest('/api/admin/pricing', { method: 'POST', body: { name, notes } })
      setName('')
      setNotes('')
      toast.push('Draft pricing version created.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function activate(versionId) {
    try {
      await apiRequest('/api/admin/pricing', { method: 'PATCH', body: { versionId } })
      toast.push('Pricing version activated.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function runPreview() {
    if (!previewVarId) return
    try {
      const r = await apiRequest('/api/admin/pricing', { method: 'POST', body: { action: 'preview', variantId: previewVarId, answers: { display_condition: 'minor_scratches', battery_health: '75_to_84' } } })
      setPreviewResult(r)
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div><h1>Pricing Engine</h1><p>Manage versioned pricing configurations and preview server-side valuations.</p></div>
      </div>
      {error && <ErrorView message={error} onRetry={reload} />}
      <div className="sa-grid-2">
        <div className="sa-card">
          <div className="sa-card-head"><h2>Create Draft Pricing Version</h2></div>
          <form onSubmit={createVersion} className="sa-form-grid">
            <label className="sa-field">Version Name<input className="sa-input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Festive Pricing v2" /></label>
            <label className="sa-field">Notes<input className="sa-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
            <button type="submit" className="sa-btn">Create Draft</button>
          </form>
        </div>

        <div className="sa-card">
          <div className="sa-card-head"><h2>Live Server Valuation Preview</h2></div>
          <div className="sa-form-grid">
            <label className="sa-field">Variant
              <select className="sa-select" value={previewVarId} onChange={(e) => setPreviewVarId(e.target.value)}>
                <option value="">Choose variant...</option>
                {(variants || []).map((v) => <option key={v.id} value={v.id}>{v.device_models?.brands?.name} {v.device_models?.name} — {v.label}</option>)}
              </select>
            </label>
            <button type="button" className="sa-btn sa-btn-secondary" onClick={runPreview}>Preview Sample</button>
          </div>
          {previewResult && (
            <div style={{ marginTop: 12, fontSize: 13 }}>
              Base: <strong>{formatINR(previewResult.base_price)}</strong> · Deductions: <strong>-{formatINR(previewResult.total_deductions)}</strong> · Estimate: <strong style={{ color: '#00684f' }}>{formatINR(previewResult.final_amount)}</strong>
            </div>
          )}
        </div>
      </div>

      <div className="sa-card">
        <div className="sa-card-head"><h2>Pricing Versions</h2></div>
        {loading ? <p>Loading versions...</p> : (
          <div className="sa-table-wrap">
            <table className="sa-table">
              <thead><tr><th>Version</th><th>Name</th><th>Notes</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {(data?.versions || []).map((v) => (
                  <tr key={v.id}>
                    <td><strong>v{v.version_number}</strong></td>
                    <td>{v.name}</td>
                    <td>{v.notes || '—'}</td>
                    <td><span className={`sa-badge ${v.status === 'active' ? 'success' : 'neutral'}`}>{v.status}</span></td>
                    <td>{v.status !== 'active' && <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => activate(v.id)}>Activate</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
