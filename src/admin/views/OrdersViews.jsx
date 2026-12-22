import { useEffect, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { apiRequest, buildApiUrl } from '../../services/api'
import { getAccessToken, getSupabaseClient } from '../../lib/supabase/browser'
import {
  ALLOWED_TRANSITIONS,
  INSPECTION_BLOCKED_ORDER_STATUSES,
  INSPECTION_PRE_PICKUP_ORDER_STATUSES,
  OFFER_ELIGIBLE_ORDER_STATUSES,
  ORDER_STATUSES,
  ORDER_STATUS_META,
  PICKUP_STATUS_META,
} from '../../lib/order-state-machine'
import { hasPermissionInSet } from '../../lib/rbac'
import { formatINR } from '../../lib/pricing'
import {
  useAdminAuth,
  useAdminQuery,
  useToast,
  ConfirmDialog,
  Modal,
  StatusBadge,
  SkeletonRows,
  EmptyView,
  ErrorView,
} from '../components/AdminUI'

const FUNCTIONAL_CHECK_FIELDS = [
  ['touchscreen', 'Touchscreen working'],
  ['cameras', 'Front & rear cameras OK'],
  ['audio', 'Speakers & mic OK'],
  ['charging_port', 'Charging port OK'],
  ['buttons', 'Physical buttons OK'],
  ['connectivity', 'SIM / Wi-Fi / Bluetooth OK'],
  ['biometrics', 'Face ID / Fingerprint OK'],
  ['original_box', 'Original box included'],
  ['original_charger', 'Original charger included'],
]

export function OrdersListView() {
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [page, setPage] = useState(1)
  const search = searchParams.get('search') || ''
  const [status, setStatus] = useState('')
  const [districtId, setDistrictId] = useState('')
  const [brandId, setBrandId] = useState('')
  const [range, setRange] = useState('')
  const [sortBy, setSortBy] = useState('created_at')

  function setSearch(val) {
    const next = new URLSearchParams(searchParams)
    if (val) next.set('search', val)
    else next.delete('search')
    setSearchParams(next, { replace: true })
  }

  const { data: meta } = useAdminQuery('/api/admin/meta')

  const qs = new URLSearchParams({ page: String(page), limit: '20', sortBy })
  if (search.trim()) qs.set('search', search.trim())
  if (status) qs.set('status', status)
  if (districtId) qs.set('districtId', districtId)
  if (brandId) qs.set('brandId', brandId)
  if (range) qs.set('range', range)

  const { data, loading, error, reload } = useAdminQuery(`/api/admin/orders?${qs}`)
  const items = data?.items || []
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 }

  useEffect(() => {
    const supabase = getSupabaseClient()
    if (!supabase) return
    const channel = supabase
      .channel('sorel-admin-orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        reload()
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [reload])

  async function handleExport() {
    try {
      const token = await getAccessToken()
      const res = await fetch(buildApiUrl('/api/admin/export?type=bookings'), {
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
      toast.push('Bookings CSV exported.')
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>All Bookings</h1>
          <p>Real-time customer smartphone buyback bookings stored in Supabase PostgreSQL.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="sa-btn sa-btn-secondary" onClick={reload}>
            <RefreshCw size={14} /> Refresh
          </button>
          <button type="button" className="sa-btn" onClick={handleExport}>
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      <div className="sa-card">
        <div className="sa-toolbar">
          <input
            className="sa-input"
            style={{ maxWidth: 260 }}
            placeholder="Search ref, name, phone, model, PIN..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          />
          <select className="sa-select" style={{ width: 'auto' }} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
            <option value="">All Statuses</option>
            {ORDER_STATUSES.map((s) => <option key={s} value={s}>{ORDER_STATUS_META[s]?.label || s}</option>)}
          </select>
          <select className="sa-select" style={{ width: 'auto' }} value={districtId} onChange={(e) => { setDistrictId(e.target.value); setPage(1) }}>
            <option value="">All Districts</option>
            {(meta?.districts || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select className="sa-select" style={{ width: 'auto' }} value={brandId} onChange={(e) => { setBrandId(e.target.value); setPage(1) }}>
            <option value="">All Brands</option>
            {(meta?.brands || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select className="sa-select" style={{ width: 'auto' }} value={range} onChange={(e) => { setRange(e.target.value); setPage(1) }}>
            <option value="">All Dates</option>
            <option value="today">Today</option>
            <option value="week">Last 7 Days</option>
            <option value="month">This Month</option>
          </select>
          <select className="sa-select" style={{ width: 'auto' }} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="created_at">Sort: Newest</option>
            <option value="pickup_date">Sort: Pickup Date</option>
            <option value="estimated_price">Sort: Estimated Price</option>
          </select>
        </div>

        {error && <ErrorView message={error} onRetry={reload} />}

        <div className="sa-table-wrap">
          <table className="sa-table">
            <thead>
              <tr>
                <th>Booking Ref</th>
                <th>Customer</th>
                <th>Device</th>
                <th>Location</th>
                <th>Estimated</th>
                <th>Final Offer</th>
                <th>Pickup</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonRows rows={6} cols={9} />
            ) : items.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={9}>
                    <EmptyView
                      title="No bookings match your filters"
                      description="Customer bookings submitted on the website are saved directly into this table."
                    />
                  </td>
                </tr>
              </tbody>
            ) : (
              <tbody>
                {items.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <strong>{o.order_reference}</strong>
                      <div style={{ fontSize: 11, color: '#758a82' }}>{new Date(o.created_at).toLocaleDateString('en-IN')}</div>
                    </td>
                    <td>
                      <div>{o.customer_name}</div>
                      <div style={{ fontSize: 11.5, color: '#556962' }}>{o.customer_phone}</div>
                    </td>
                    <td>
                      <div>{o.brand_name_snapshot || o.device_models?.brands?.name} {o.model_name_snapshot || o.device_models?.name}</div>
                      <div style={{ fontSize: 11.5, color: '#556962' }}>{o.variant_label_snapshot || o.device_variants?.label}</div>
                    </td>
                    <td>
                      <div>{o.city_name_snapshot || o.cities?.name}, {o.district_name_snapshot || o.districts?.name}</div>
                      <div style={{ fontSize: 11.5, color: '#758a82' }}>{o.pincode_snapshot || o.pincodes?.code}</div>
                    </td>
                    <td>{formatINR(o.estimated_price)}</td>
                    <td>
                      <strong style={{ color: '#00684f' }}>
                        {o.actual_purchase_price ? formatINR(o.actual_purchase_price) : '—'}
                      </strong>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div>{o.pickup_date}</div>
                      <div style={{ color: '#758a82' }}>{o.pickup_slot_label}</div>
                    </td>
                    <td><StatusBadge status={o.status} /></td>
                    <td>
                      <Link to={`/admin/orders/${o.id}`} className="sa-btn sa-btn-secondary sa-btn-sm">
                        Details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>

        <div className="sa-pagination">
          <span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} bookings)</span>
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

export function OrderDetailView() {
  const { id } = useParams()
  const { data: order, loading, error, reload } = useAdminQuery(`/api/admin/orders/${id}`)

  if (loading) return <div className="sa-card"><p>Loading booking details...</p></div>
  if (error) return <ErrorView message={error} onRetry={reload} />
  if (!order) return <ErrorView message="Booking not found." />

  return <OrderDetailContent key={order.id} order={order} reload={reload} />
}

function buildInspectionFormState(inspection) {
  const existingFindings = inspection?.functionality_findings || {}
  return {
    displayCondition: inspection?.display_condition || '',
    bodyCondition: inspection?.body_condition || '',
    batteryHealthPct: inspection?.battery_health_pct ?? '',
    functionalityFindings: {
      touchscreen: existingFindings.touchscreen ?? true,
      cameras: existingFindings.cameras ?? true,
      audio: existingFindings.audio ?? true,
      charging_port: existingFindings.charging_port ?? true,
      buttons: existingFindings.buttons ?? true,
      connectivity: existingFindings.connectivity ?? true,
      biometrics: existingFindings.biometrics ?? true,
      original_box: existingFindings.original_box ?? false,
      original_charger: existingFindings.original_charger ?? false,
    },
    repairHistoryNotes: inspection?.repair_history_notes || '',
    waterDamageDetected: Boolean(inspection?.water_damage_detected),
    imei: '',
    imeiVerified: Boolean(inspection?.imei_verified),
    internalRemarks: inspection?.internal_remarks || '',
  }
}

function OrderDetailContent({ order, reload }) {
  const toast = useToast()
  const location = useLocation()
  const me = useAdminAuth()
  const canViewPickups = hasPermissionInSet(me?.roles || [], me?.permissions || [], 'pickups.view')
  const canEditInspection = hasPermissionInSet(me?.roles || [], me?.permissions || [], ['inspections.edit', 'orders.edit'])
  const canApproveInspection = hasPermissionInSet(me?.roles || [], me?.permissions || [], ['inspections.approve', 'orders.approve'])
  const { data: pickupMeta } = useAdminQuery(canViewPickups ? '/api/admin/pickups' : null)
  const agents = pickupMeta?.agents || []
  const slots = pickupMeta?.slots || []

  const [nextStatus, setNextStatus] = useState('')
  const [statusReason, setStatusReason] = useState('')
  const [statusBusy, setStatusBusy] = useState(false)
  const [pickupBusy, setPickupBusy] = useState(false)
  const [pickupForm, setPickupForm] = useState({
    agentId: order.pickup_assignments?.agent_id || '',
    scheduledDate: order.pickup_assignments?.scheduled_date || order.pickup_date || '',
    pickupSlotId: order.pickup_slot_id || '',
    notes: '',
  })

  const activeInspection = Array.isArray(order.inspections) ? order.inspections[0] : order.inspections
  const [inspDraft, setInspDraft] = useState(null)
  const insp = inspDraft ?? buildInspectionFormState(activeInspection)
  const inspDirty = inspDraft !== null
  const [inspBusy, setInspBusy] = useState(false)
  const [inspFeedback, setInspFeedback] = useState(null)

  // Scroll smoothly to #inspection section when navigated from Inspections queue
  useEffect(() => {
    if (location.hash === '#inspection') {
      const el = document.getElementById('inspection')
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [location.hash])

  // Private inspection photo upload & signed URL preview state
  const [photoType, setPhotoType] = useState('front')
  const [photoUploading, setPhotoUploading] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [previewPhoto, setPreviewPhoto] = useState(null)
  const [deletePhotoTarget, setDeletePhotoTarget] = useState(null)

  const [offerPrice, setOfferPrice] = useState(() => (order.actual_purchase_price ? String(order.actual_purchase_price) : ''))
  const [offerNotes, setOfferNotes] = useState('')
  const [offerBusy, setOfferBusy] = useState(false)
  const [confirmOffer, setConfirmOffer] = useState(false)

  const [pay, setPay] = useState(() => ({
    amount: order.actual_purchase_price ? String(order.actual_purchase_price) : String(order.estimated_price || ''),
    method: 'UPI',
    beneficiaryName: order.customer_name || '',
    transactionReference: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    status: 'PAID',
    remarks: '',
    completePurchase: true,
  }))
  const [payBusy, setPayBusy] = useState(false)
  const [confirmPay, setConfirmPay] = useState(false)

  // Warn before leaving with unsaved inspection edits
  useEffect(() => {
    if (!inspDirty) return
    const handler = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [inspDirty])

  const allowedNext = ALLOWED_TRANSITIONS[order.status] || []
  const answers = Object.entries(order.assessment_answers_snapshot || {})
  const canPay = ['OFFER_ACCEPTED', 'PAYMENT_PENDING', 'PAYMENT_COMPLETED'].includes(order.status)
  const inspectionLocked = INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status) || !canEditInspection
  const inspectionPrePickup = INSPECTION_PRE_PICKUP_ORDER_STATUSES.has(order.status)
  const canSendOffer = OFFER_ELIGIBLE_ORDER_STATUSES.has(order.status)
  const inspectionPhotos = activeInspection?.inspection_photos || []

  function updateInsp(patch) {
    setInspDraft((prev) => ({ ...(prev ?? buildInspectionFormState(activeInspection)), ...patch }))
    setInspFeedback(null)
  }

  async function submitStatus(e) {
    e.preventDefault()
    if (statusBusy) return
    setStatusBusy(true)
    try {
      await apiRequest(`/api/admin/orders/${order.id}/status`, { method: 'PATCH', body: { status: nextStatus, reason: statusReason } })
      toast.push(`Order moved to ${nextStatus}.`)
      setNextStatus('')
      setStatusReason('')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setStatusBusy(false)
    }
  }

  async function submitPickupAssign(e) {
    e.preventDefault()
    if (pickupBusy) return
    setPickupBusy(true)
    try {
      await apiRequest('/api/admin/pickups', {
        method: 'POST',
        body: {
          orderId: order.id,
          agentId: pickupForm.agentId,
          scheduledDate: pickupForm.scheduledDate,
          pickupSlotId: pickupForm.pickupSlotId || undefined,
          notes: pickupForm.notes,
        },
      })
      toast.push('Pickup assignment saved.')
      setPickupForm((prev) => ({ ...prev, notes: '' }))
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setPickupBusy(false)
    }
  }

  async function saveInspection(statusMode) {
    if (inspBusy || inspectionLocked) return
    setInspFeedback(null)

    if (statusMode !== 'IN_PROGRESS') {
      if (insp.displayCondition.trim().length < 2) {
        setInspFeedback({ tone: 'danger', text: 'Enter the physical display condition before submitting.' })
        return
      }
      if (insp.bodyCondition.trim().length < 2) {
        setInspFeedback({ tone: 'danger', text: 'Enter the physical body condition before submitting.' })
        return
      }
      if (insp.batteryHealthPct === '' || insp.batteryHealthPct === null || Number.isNaN(Number(insp.batteryHealthPct))) {
        setInspFeedback({ tone: 'danger', text: 'Enter battery health percentage (0–100) before submitting.' })
        return
      }
      if (insp.imei && !/^\d{15}$/.test(insp.imei)) {
        setInspFeedback({ tone: 'danger', text: 'IMEI must be exactly 15 digits (or leave blank).' })
        return
      }
    }

    setInspBusy(true)
    try {
      await apiRequest(`/api/admin/orders/${order.id}/inspection`, {
        method: 'POST',
        body: {
          ...insp,
          status: statusMode,
          batteryHealthPct: insp.batteryHealthPct === '' ? null : Number(insp.batteryHealthPct),
        },
      })
      setInspDraft(null)
      const msg =
        statusMode === 'IN_PROGRESS'
          ? 'Inspection draft saved.'
          : statusMode === 'VERIFIED'
            ? 'Inspection marked verified.'
            : statusMode === 'REJECTED'
              ? 'Inspection marked rejected.'
              : 'Physical inspection submitted.'
      setInspFeedback({ tone: 'success', text: msg })
      toast.push(msg)
      reload()
    } catch (err) {
      const msg = err.message || 'Could not save inspection.'
      setInspFeedback({ tone: 'danger', text: msg })
      toast.push(msg, 'error')
    } finally {
      setInspBusy(false)
    }
  }

  async function handlePrivatePhotoUpload(file) {
    if (!file || photoUploading || inspectionLocked) return
    setPhotoError('')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      const msg = 'Allowed inspection photo types: JPEG, PNG, WebP.'
      setPhotoError(msg)
      toast.push(msg, 'error')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      const msg = 'Inspection photo must be 10 MB or smaller.'
      setPhotoError(msg)
      toast.push(msg, 'error')
      return
    }
    const supabase = getSupabaseClient()
    if (!supabase) {
      const msg = 'Supabase browser client is not configured.'
      setPhotoError(msg)
      toast.push(msg, 'error')
      return
    }

    setPhotoUploading(true)
    try {
      // 1. Obtain authorized signed upload token + path from backend
      const signed = await apiRequest('/api/admin/inspections/upload-url', {
        method: 'POST',
        body: {
          action: 'upload',
          orderId: order.id,
          photoType,
          contentType: file.type,
          fileSizeBytes: file.size,
        },
      })
      // 2. Upload via Supabase Storage SDK (FormData + token query param + x-upsert)
      const { error: uploadErr } = await supabase.storage
        .from(signed.bucket)
        .uploadToSignedUrl(signed.path, signed.token, file, {
          contentType: file.type,
          upsert: false,
        })
      if (uploadErr) {
        throw new Error(uploadErr.message || 'Direct private storage upload failed.')
      }
      // 3. Persist inspection_photos metadata row
      await apiRequest(`/api/admin/orders/${order.id}/inspection/photos`, {
        method: 'POST',
        body: { storagePath: signed.path, photoType },
      })
      toast.push('Private inspection photo uploaded securely.')
      reload()
    } catch (err) {
      const msg = err.message || 'Photo upload failed.'
      setPhotoError(msg)
      toast.push(msg, 'error')
    } finally {
      setPhotoUploading(false)
    }
  }

  async function openPrivatePhoto(photo) {
    try {
      const res = await apiRequest('/api/admin/inspections/upload-url', {
        method: 'POST',
        body: { action: 'download', photoId: photo.id },
      })
      setPreviewPhoto({ ...photo, url: res.signedUrl, expiresInSeconds: res.expiresInSeconds })
    } catch (err) {
      toast.push(err.message || 'Could not load signed URL.', 'error')
    }
  }

  async function confirmDeletePhoto() {
    if (!deletePhotoTarget) return
    try {
      await apiRequest(`/api/admin/orders/${order.id}/inspection/photos?photoId=${deletePhotoTarget.id}`, {
        method: 'DELETE',
      })
      toast.push('Inspection photo removed.')
      setDeletePhotoTarget(null)
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  async function submitOffer() {
    if (offerBusy) return
    setConfirmOffer(false)
    setOfferBusy(true)
    try {
      const r = await apiRequest(`/api/admin/orders/${order.id}/offer`, {
        method: 'POST',
        body: { offeredPrice: Number(offerPrice), notes: offerNotes },
      })
      toast.push(`Final offer revision #${r.offer.revision_number} sent to customer.`)
      setOfferNotes('')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setOfferBusy(false)
    }
  }

  async function submitPayment() {
    if (payBusy) return
    setConfirmPay(false)
    setPayBusy(true)
    try {
      await apiRequest(`/api/admin/orders/${order.id}/payment`, {
        method: 'POST',
        body: { ...pay, amount: Number(pay.amount) },
      })
      toast.push('Manual payment recorded and audited.')
      reload()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setPayBusy(false)
    }
  }

  return (
    <>
      <div className="sa-page-head">
        <div>
          <Link to="/admin/orders" className="sa-btn sa-btn-ghost sa-btn-sm" style={{ paddingLeft: 0, marginBottom: 4 }}>
            <ArrowLeft size={14} /> Back to All Bookings
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1>{order.order_reference}</h1>
            <StatusBadge status={order.status} />
          </div>
          <p>Created {new Date(order.created_at).toLocaleString('en-IN')} · Updated {new Date(order.updated_at).toLocaleString('en-IN')}</p>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div className="sa-kpi" style={{ padding: '10px 14px', flex: '1 1 130px' }}>
            <span className="sa-kpi-label">Initial Estimate</span>
            <span className="sa-kpi-value" style={{ fontSize: 18, color: '#556962' }}>{formatINR(order.estimated_price)}</span>
          </div>
          <div className="sa-kpi" style={{ padding: '10px 14px' }}>
            <span className="sa-kpi-label">Actual Offered Price</span>
            <span className="sa-kpi-value" style={{ fontSize: 18 }}>
              {order.actual_purchase_price ? formatINR(order.actual_purchase_price) : 'Pending'}
            </span>
          </div>
        </div>
      </div>

      <div className="sa-grid-2">
        <div className="sa-card">
          <div className="sa-card-head"><h2>Customer &amp; Pickup Information</h2></div>
          <dl className="sa-dl">
            <dt>Name</dt><dd>{order.customer_name}</dd>
            <dt>Mobile</dt><dd>{order.customer_phone}</dd>
            <dt>Email</dt><dd>{order.customer_email || '—'}</dd>
            <dt>Address</dt><dd>{order.address_snapshot?.line1} {order.address_snapshot?.line2} {order.address_snapshot?.landmark}</dd>
            <dt>City / District</dt><dd>{order.city_name_snapshot || order.cities?.name}, {order.district_name_snapshot || order.districts?.name}</dd>
            <dt>Pincode</dt><dd>{order.pincode_snapshot || order.pincodes?.code}</dd>
            <dt>Pickup Slot</dt><dd>{order.pickup_date} · {order.pickup_slot_label}</dd>
            <dt>Pickup Status</dt>
            <dd>
              {order.pickup_assignments ? (
                <span>
                  {PICKUP_STATUS_META[order.pickup_assignments.status]?.label || order.pickup_assignments.status} · Agent: <strong>{order.pickup_assignments.agent?.full_name || 'Unassigned'}</strong>
                </span>
              ) : 'Not yet assigned'}
            </dd>
          </dl>
        </div>

        <div className="sa-card">
          <div className="sa-card-head"><h2>Device &amp; Customer Assessment</h2></div>
          <dl className="sa-dl">
            <dt>Brand</dt><dd>{order.brand_name_snapshot || order.device_models?.brands?.name}</dd>
            <dt>Series</dt><dd>{order.device_models?.series || '—'}</dd>
            <dt>Model</dt><dd>{order.model_name_snapshot || order.device_models?.name}</dd>
            <dt>Variant</dt><dd>{order.variant_label_snapshot || order.device_variants?.label}</dd>
            <dt>IMEI (Masked)</dt><dd style={{ fontFamily: 'monospace' }}>{order.imei_masked}</dd>
            <dt>Offer Response</dt><dd>{order.customer_offer_response || 'PENDING'}</dd>
          </dl>
          {answers.length > 0 && (
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #e2e8e5', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {answers.map(([k, v]) => (
                <span key={k} className="sa-badge neutral">{k.replace(/_/g, ' ')}: {String(v)}</span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Inline Pickup Assignment */}
      {canViewPickups && !['PURCHASE_COMPLETED', 'CANCELLED'].includes(order.status) && (
        <div className="sa-card">
          <div className="sa-card-head">
            <h2>Pickup Assignment &amp; Scheduling</h2>
            <Link to="/admin/pickups" className="sa-btn sa-btn-ghost sa-btn-sm">All Pickups</Link>
          </div>
          <form onSubmit={submitPickupAssign} className="sa-form-grid">
            <label className="sa-field">
              Pickup Agent
              <select className="sa-select" required value={pickupForm.agentId} onChange={(e) => setPickupForm({ ...pickupForm, agentId: e.target.value })}>
                <option value="">Select agent...</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.full_name} ({a.roles.join(', ')})</option>)}
              </select>
            </label>
            <label className="sa-field">
              Date
              <input className="sa-input" type="date" required value={pickupForm.scheduledDate} onChange={(e) => setPickupForm({ ...pickupForm, scheduledDate: e.target.value })} />
            </label>
            <label className="sa-field">
              Slot
              <select className="sa-select" value={pickupForm.pickupSlotId} onChange={(e) => setPickupForm({ ...pickupForm, pickupSlotId: e.target.value })}>
                <option value="">Keep: {order.pickup_slot_label}</option>
                {slots.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            <label className="sa-field">
              Note
              <input className="sa-input" value={pickupForm.notes} onChange={(e) => setPickupForm({ ...pickupForm, notes: e.target.value })} placeholder="Dispatch instructions" />
            </label>
            <button type="submit" className="sa-btn" disabled={pickupBusy}>
              {pickupBusy ? 'Saving...' : order.pickup_assignments ? 'Reassign / Update Pickup' : 'Assign Pickup'}
            </button>
          </form>
        </div>
      )}

      {/* Order Status Transitions */}
      <div className="sa-card">
        <div className="sa-card-head"><h2>Order Status Lifecycle</h2></div>
        {allowedNext.length === 0 ? (
          <p style={{ fontSize: 13, color: '#556962', margin: 0 }}>Order is in a terminal state.</p>
        ) : (
          <form onSubmit={submitStatus} className="sa-form-grid">
            <label className="sa-field">
              Next Status
              <select className="sa-select" required value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                <option value="">Choose allowed transition...</option>
                {allowedNext.map((s) => <option key={s} value={s}>{ORDER_STATUS_META[s]?.label || s}</option>)}
              </select>
            </label>
            <label className="sa-field">
              Notes / Reason
              <input className="sa-input" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="Required for cancel/reject" />
            </label>
            <button type="submit" className="sa-btn" disabled={!nextStatus || statusBusy}>{statusBusy ? 'Updating...' : 'Update Status'}</button>
          </form>
        )}
      </div>

      {/* Physical Inspection + Private Evidence Photos */}
      <div className="sa-card" id="inspection">
        <div className="sa-card-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h2>Physical Inspection</h2>
              {activeInspection && <StatusBadge status={activeInspection.status} domain="inspection" />}
            </div>
            <span style={{ fontSize: 12, color: '#556962' }}>
              {activeInspection
                ? `Inspector: ${activeInspection.inspector?.full_name || 'Assigned'}${activeInspection.submitted_at ? ` · Submitted ${new Date(activeInspection.submitted_at).toLocaleString('en-IN')}` : ''}`
                : 'Not yet recorded'}
              {inspDirty ? ' · Unsaved changes' : ''}
            </span>
          </div>
          {inspDirty && <span className="sa-badge warning">Unsaved</span>}
        </div>

        {inspectionLocked && (
          <div className="sa-alert" style={{ marginBottom: 12 }}>
            {INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status)
              ? `Inspection record is read-only because booking status is ${ORDER_STATUS_META[order.status]?.label || order.status}.`
              : 'You have read-only access to this physical inspection record.'}
          </div>
        )}
        {!inspectionLocked && inspectionPrePickup && (
          <div className="sa-alert warning" style={{ marginBottom: 12 }}>
            Pickup is not marked Collected (VISITED) yet. You can save a draft now, and submit once the device is collected.
          </div>
        )}
        {inspFeedback && (
          <div className={`sa-alert ${inspFeedback.tone === 'danger' ? 'danger' : ''}`} style={{ marginBottom: 12 }}>
            <span>{inspFeedback.text}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void saveInspection('SUBMITTED')
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div className="sa-form-grid">
            <label className="sa-field">Display Condition<input className="sa-input" disabled={inspectionLocked} value={insp.displayCondition} onChange={(e) => updateInsp({ displayCondition: e.target.value })} placeholder="e.g. Flawless / Minor hairline scratch" /></label>
            <label className="sa-field">Body Condition<input className="sa-input" disabled={inspectionLocked} value={insp.bodyCondition} onChange={(e) => updateInsp({ bodyCondition: e.target.value })} placeholder="e.g. Light wear, no dents" /></label>
            <label className="sa-field">Battery Health %<input className="sa-input" type="number" min={0} max={100} disabled={inspectionLocked} value={insp.batteryHealthPct} onChange={(e) => updateInsp({ batteryHealthPct: e.target.value })} placeholder="0-100" /></label>
            <label className="sa-field">15-Digit IMEI (Hashed &amp; Masked)<input className="sa-input" maxLength={15} disabled={inspectionLocked} value={insp.imei} onChange={(e) => updateInsp({ imei: e.target.value.replace(/\D/g, '') })} placeholder={activeInspection?.imei_masked ? `Current: ${activeInspection.imei_masked}` : 'Leave blank to keep existing'} /></label>
            <label className="sa-field">Repair History<input className="sa-input" disabled={inspectionLocked} value={insp.repairHistoryNotes} onChange={(e) => updateInsp({ repairHistoryNotes: e.target.value })} /></label>
            <label className="sa-field">Internal Remarks (Staff-Only)<input className="sa-input" disabled={inspectionLocked} value={insp.internalRemarks} onChange={(e) => updateInsp({ internalRemarks: e.target.value })} placeholder="Never shown to customer" /></label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8, padding: '10px 12px', background: '#f8faf9', borderRadius: 6, border: '1px solid #e2e8e5' }}>
            {FUNCTIONAL_CHECK_FIELDS.map(([key, label]) => (
              <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  style={{ width: 'auto' }}
                  disabled={inspectionLocked}
                  checked={Boolean(insp.functionalityFindings[key])}
                  onChange={(e) =>
                    updateInsp({
                      functionalityFindings: { ...insp.functionalityFindings, [key]: e.target.checked },
                    })
                  }
                />
                {label}
              </label>
            ))}
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 600 }}>
              <input type="checkbox" style={{ width: 'auto' }} disabled={inspectionLocked} checked={insp.imeiVerified} onChange={(e) => updateInsp({ imeiVerified: e.target.checked })} />
              IMEI Verified
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: '#b42318', fontWeight: 600 }}>
              <input type="checkbox" style={{ width: 'auto' }} disabled={inspectionLocked} checked={insp.waterDamageDetected} onChange={(e) => updateInsp({ waterDamageDetected: e.target.checked })} />
              Water Damage Detected
            </label>
          </div>

          {!inspectionLocked && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="sa-btn sa-btn-secondary" disabled={inspBusy} onClick={() => saveInspection('IN_PROGRESS')}>
                {inspBusy ? 'Saving...' : 'Save Draft'}
              </button>
              <button type="submit" className="sa-btn" disabled={inspBusy || inspectionPrePickup}>
                {inspBusy ? 'Saving...' : 'Submit Physical Inspection'}
              </button>
              {canApproveInspection && !inspectionPrePickup && (
                <>
                  <button type="button" className="sa-btn sa-btn-secondary" disabled={inspBusy} onClick={() => saveInspection('VERIFIED')}>
                    Mark Verified
                  </button>
                  <button type="button" className="sa-btn sa-btn-ghost" style={{ color: '#b42318' }} disabled={inspBusy} onClick={() => saveInspection('REJECTED')}>
                    Reject Inspection
                  </button>
                </>
              )}
            </div>
          )}
        </form>

        {/* Private Evidence Photos Section */}
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid #e2e8e5' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
            <div>
              <strong style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Camera size={15} /> Private Inspection Evidence ({inspectionPhotos.length})
              </strong>
              <span style={{ fontSize: 11.5, color: '#758a82' }}>
                Stored in private bucket <code>inspection-evidence</code> (max 10 MB, JPEG/PNG/WebP); accessed only via 120-second signed URLs.
              </span>
            </div>
            {!inspectionLocked && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select className="sa-select" style={{ width: 'auto' }} value={photoType} onChange={(e) => setPhotoType(e.target.value)}>
                  <option value="front">Front</option>
                  <option value="back">Back</option>
                  <option value="screen_on">Screen On</option>
                  <option value="imei">IMEI Photo</option>
                  <option value="damage">Damage Close-up</option>
                  <option value="id_proof">ID Proof</option>
                  <option value="other">Other</option>
                </select>
                <label className="sa-btn sa-btn-secondary sa-btn-sm" style={{ cursor: photoUploading ? 'not-allowed' : 'pointer', opacity: photoUploading ? 0.65 : 1 }}>
                  {photoUploading ? 'Uploading...' : 'Upload Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={photoUploading}
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      void handlePrivatePhotoUpload(f)
                    }}
                  />
                </label>
              </div>
            )}
          </div>
          {photoError && (
            <div className="sa-alert danger" style={{ marginBottom: 10 }}>
              <span>{photoError}</span>
            </div>
          )}

          {inspectionPhotos.length === 0 ? (
            <p style={{ fontSize: 12.5, color: '#758a82', margin: 0 }}>No private inspection photos uploaded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {inspectionPhotos.map((ph) => (
                <div key={ph.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', border: '1px solid #e2e8e5', borderRadius: 6, background: '#fff', fontSize: 12 }}>
                  <strong style={{ textTransform: 'uppercase', fontSize: 11 }}>{ph.photo_type}</strong>
                  <span style={{ color: '#758a82' }}>{new Date(ph.created_at).toLocaleDateString('en-IN')}</span>
                  <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={() => openPrivatePhoto(ph)}>
                    <Eye size={12} /> View
                  </button>
                  {!inspectionLocked && (
                    <button type="button" className="sa-btn sa-btn-ghost sa-btn-sm" onClick={() => setDeletePhotoTarget(ph)} aria-label="Delete photo">
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Final Purchase Offer */}
      <div className="sa-card">
        <div className="sa-card-head">
          <h2>Final Purchase Offer &amp; Revision History</h2>
        </div>
        {!canSendOffer && (
          <div className="sa-alert warning" style={{ marginBottom: 12 }}>
            {INSPECTION_BLOCKED_ORDER_STATUSES.has(order.status)
              ? `Final offer cannot be revised once order is in status ${ORDER_STATUS_META[order.status]?.label || order.status}.`
              : 'Complete and submit the physical inspection above before sending a final purchase offer.'}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (canSendOffer && !offerBusy) setConfirmOffer(true)
          }}
          className="sa-form-grid"
        >
          <label className="sa-field">
            Actual Purchase Price (INR)
            <input className="sa-input" type="number" min={1} required disabled={!canSendOffer || offerBusy} value={offerPrice} onChange={(e) => setOfferPrice(e.target.value)} placeholder="e.g. 24500" />
          </label>
          <label className="sa-field">
            Notes for Customer
            <input className="sa-input" disabled={!canSendOffer || offerBusy} value={offerNotes} onChange={(e) => setOfferNotes(e.target.value)} placeholder="Explain price adjustment from estimate if any" />
          </label>
          <button type="submit" className="sa-btn" disabled={!canSendOffer || offerBusy}>{offerBusy ? 'Sending...' : 'Send Final Offer'}</button>
        </form>
        {(order.offers || []).length > 0 && (
          <div className="sa-table-wrap" style={{ marginTop: 14 }}>
            <table className="sa-table">
              <thead><tr><th>Revision</th><th>Initial Estimate</th><th>Offered Price</th><th>Status</th><th>Notes / Customer Reason</th><th>Date</th></tr></thead>
              <tbody>
                {order.offers.map((off) => (
                  <tr key={off.id}>
                    <td><strong>#{off.revision_number}</strong></td>
                    <td>{formatINR(off.estimated_price_snapshot)}</td>
                    <td><strong style={{ color: '#00684f' }}>{formatINR(off.offered_price)}</strong></td>
                    <td><StatusBadge status={off.status} label={off.status} /></td>
                    <td>{off.response_reason || off.notes || '—'}</td>
                    <td style={{ fontSize: 12 }}>{new Date(off.created_at).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manual Payment Recording */}
      <div className="sa-card">
        <div className="sa-card-head">
          <div>
            <h2>Manual Payment Recording (Admin Verified)</h2>
            <span style={{ fontSize: 12, color: '#556962' }}>
              Payments are recorded manually by an authorized admin after transfer completion; duplicate payouts are blocked on the server.
            </span>
          </div>
        </div>
        {!canPay ? (
          <p style={{ fontSize: 13, color: '#556962', margin: 0 }}>
            Payment recording unlocks only after the customer accepts the final purchase offer.
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setConfirmPay(true)
            }}
            className="sa-form-grid"
          >
            <label className="sa-field">Amount (INR)<input className="sa-input" type="number" required value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></label>
            <label className="sa-field">Method
              <select className="sa-select" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                <option value="UPI">UPI (Manual)</option>
                <option value="IMPS">IMPS (Manual)</option>
                <option value="NEFT">NEFT (Manual)</option>
                <option value="BANK_TRANSFER">Bank Transfer (Manual)</option>
                <option value="CASH">Cash (Manual)</option>
              </select>
            </label>
            <label className="sa-field">Transaction Ref / UTR<input className="sa-input" required value={pay.transactionReference} onChange={(e) => setPay({ ...pay, transactionReference: e.target.value })} placeholder="UTR / Receipt No" /></label>
            <label className="sa-field">Payment Date<input className="sa-input" type="date" required value={pay.paymentDate} onChange={(e) => setPay({ ...pay, paymentDate: e.target.value })} /></label>
            <label className="sa-field">Remarks<input className="sa-input" value={pay.remarks} onChange={(e) => setPay({ ...pay, remarks: e.target.value })} /></label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={pay.completePurchase} onChange={(e) => setPay({ ...pay, completePurchase: e.target.checked })} style={{ width: 'auto' }} /> Complete Purchase &amp; Add to Inventory
            </label>
            <button type="submit" className="sa-btn" disabled={payBusy}>{payBusy ? 'Recording...' : 'Record Manual Payment'}</button>
          </form>
        )}
      </div>

      {/* Immutable Order History */}
      <div className="sa-card">
        <div className="sa-card-head"><h2>Order Status Timeline</h2></div>
        <ul className="sa-timeline">
          {(order.order_status_history || []).map((h) => (
            <li key={h.id}>
              <strong>{ORDER_STATUS_META[h.to_status]?.label || h.to_status}</strong>{' '}
              <span style={{ color: '#758a82' }}>· {h.actor_role || 'system'} · {new Date(h.created_at).toLocaleString('en-IN')}</span>
              {h.reason && <div style={{ color: '#556962', marginTop: 2 }}>{h.reason}</div>}
            </li>
          ))}
        </ul>
      </div>

      {previewPhoto && (
        <Modal title={`Private Evidence · ${previewPhoto.photo_type.toUpperCase()}`} onClose={() => setPreviewPhoto(null)}>
          <img src={previewPhoto.url} alt={previewPhoto.photo_type} style={{ maxWidth: '100%', maxHeight: '65vh', borderRadius: 6, display: 'block', margin: '0 auto' }} />
          <p style={{ fontSize: 11.5, color: '#758a82', marginTop: 10, textAlign: 'center' }}>
            Short-lived signed link (expires in {previewPhoto.expiresInSeconds}s). Do not share externally.
          </p>
        </Modal>
      )}

      {deletePhotoTarget && (
        <ConfirmDialog
          title="Delete inspection photo?"
          message="This removes the private photo from storage and the inspection record."
          confirmLabel="Delete Photo"
          onConfirm={confirmDeletePhoto}
          onCancel={() => setDeletePhotoTarget(null)}
        />
      )}

      {confirmOffer && (
        <ConfirmDialog
          title="Send Final Purchase Offer?"
          message={`Send a final purchase offer of ${formatINR(offerPrice)} to ${order.customer_name}? The customer must accept this offer before payment can be recorded.`}
          confirmLabel="Send Offer"
          danger={false}
          onConfirm={submitOffer}
          onCancel={() => setConfirmOffer(false)}
        />
      )}

      {confirmPay && (
        <ConfirmDialog
          title="Record Manual Payment?"
          message={`Confirm that ${formatINR(pay.amount)} via ${pay.method} (Ref: ${pay.transactionReference}) has been disbursed to ${order.customer_name}.`}
          confirmLabel="Confirm Payment"
          danger={false}
          onConfirm={submitPayment}
          onCancel={() => setConfirmPay(false)}
        />
      )}
    </>
  )
}
