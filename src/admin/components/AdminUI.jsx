import { useCallback, useEffect, useState } from 'react'
import { X, Upload, CheckCircle2, AlertCircle } from 'lucide-react'
import { apiRequest } from '../../services/api'
import { INSPECTION_STATUS_META, ORDER_STATUS_META } from '../../lib/order-state-machine'
import { ToastContext, useToast } from './adminHooks'

/* eslint-disable react-refresh/only-export-components */
export { useToast, useAdminQuery, useAdminAuth } from './adminHooks'
/* eslint-enable react-refresh/only-export-components */

// ----------------------------------------------------------------------------
// Toast Notifications
// ----------------------------------------------------------------------------
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const push = useCallback((message, tone = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    setToasts((prev) => [...prev, { id, message, tone }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 3600)
  }, [])

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div className="sa-toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`sa-toast ${t.tone}`}>
            {t.tone === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
            <span style={{ flex: 1 }}>{t.message}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              style={{ background: 'transparent', color: '#fff', border: 0, cursor: 'pointer', padding: 0 }}
              aria-label="Dismiss"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

// ----------------------------------------------------------------------------
// Reusable Enterprise Primitives
// ----------------------------------------------------------------------------
export function StatusBadge({ status, label, domain = 'order' }) {
  const dict = domain === 'inspection' ? INSPECTION_STATUS_META : ORDER_STATUS_META
  const meta =
    dict[status] ||
    ORDER_STATUS_META[status] ||
    INSPECTION_STATUS_META[status] || { label: label || String(status || 'Unknown'), tone: 'neutral' }
  return <span className={`sa-badge ${meta.tone}`}>{label || meta.label}</span>
}

export function SkeletonRows({ rows = 5, cols = 5 }) {
  return (
    <tbody>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r}>
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c}><div className="sa-skeleton" style={{ width: c === 0 ? '70%' : '55%' }} /></td>
          ))}
        </tr>
      ))}
    </tbody>
  )
}

export function EmptyView({ title, description, action }) {
  return (
    <div className="sa-empty">
      <strong>{title}</strong>
      {description && <p style={{ fontSize: 12.5, margin: '4px 0 12px' }}>{description}</p>}
      {action}
    </div>
  )
}

export function ErrorView({ message, onRetry }) {
  return (
    <div className="sa-alert danger">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="sa-btn sa-btn-secondary sa-btn-sm" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  )
}

export function Modal({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="sa-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="sa-modal" onClick={(e) => e.stopPropagation()}>
        <div className="sa-modal-head">
          <h3>{title}</h3>
          <button type="button" className="sa-btn sa-btn-ghost sa-btn-sm" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="sa-modal-body">{children}</div>
        {footer && <div className="sa-modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger = true, onConfirm, onCancel }) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="sa-btn sa-btn-secondary" onClick={onCancel}>Cancel</button>
          <button type="button" className={`sa-btn ${danger ? 'sa-btn-danger' : ''}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ margin: 0, fontSize: 13.5, color: '#334740' }}>{message}</p>
    </Modal>
  )
}

// ----------------------------------------------------------------------------
// Drag & Drop Image Uploader (Uploads to public Supabase `catalogue-assets`)
// ----------------------------------------------------------------------------
export function ImageUploader({ label = 'Image', value, onChange, folder = 'general', uploadUrl = '/api/admin/media/upload', onBusyChange }) {
  const toast = useToast()
  const [uploading, setUploading] = useState(false)

  async function handleFile(file) {
    if (!file || uploading) return
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'].includes(file.type)) {
      toast.push('Allowed formats: JPEG, PNG, WebP, SVG.', 'error')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.push('Maximum image size is 5 MB.', 'error')
      return
    }
    setUploading(true)
    onBusyChange?.(true)
    try {
      const dataBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      const res = await apiRequest(uploadUrl, {
        method: 'POST',
        body: { filename: file.name, contentType: file.type, dataBase64, folder },
      })
      onChange(res.url)
      toast.push('Image uploaded to catalogue storage.')
    } catch (err) {
      toast.push(err.message || 'Upload failed.', 'error')
    } finally {
      setUploading(false)
      onBusyChange?.(false)
    }
  }

  return (
    <label className="sa-field">
      {label}
      <div
        className="sa-dropzone"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          handleFile(e.dataTransfer.files?.[0])
        }}
      >
        {value ? (
          <img src={value} alt="Preview" className="sa-thumb" />
        ) : (
          <div className="sa-thumb" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#758a82' }}>
            <Upload size={16} />
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/svg+xml"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              handleFile(file)
            }}
            style={{ fontSize: 12, padding: 0, border: 0, background: 'transparent', minHeight: 'auto' }}
          />
          <div style={{ fontSize: 11, color: '#758a82', marginTop: 2 }}>
            {uploading ? 'Uploading...' : 'Drag & drop or choose image (max 5 MB, JPEG/PNG/WebP/SVG)'}
          </div>
        </div>
      </div>
    </label>
  )
}

// ----------------------------------------------------------------------------
// Crisp Zero-Dependency Bar Chart (Real DB Data Only)
// ----------------------------------------------------------------------------
export function SimpleBarChart({ items = [], emptyLabel = 'No data recorded yet.' }) {
  if (!items || items.length === 0) {
    return <p style={{ fontSize: 12.5, color: '#758a82', margin: '12px 0' }}>{emptyLabel}</p>
  }
  const max = Math.max(...items.map((i) => Number(i.value || 0)), 1)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      {items.map((item) => {
        const pct = Math.max(2, Math.round((Number(item.value || 0) / max) * 100))
        return (
          <div key={item.label} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 48px', alignItems: 'center', gap: 10, fontSize: 12.5 }}>
            <span style={{ color: '#334740', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {item.label}
            </span>
            <div style={{ height: 8, background: '#edf2ef', borderRadius: 99, overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: '#00684f', borderRadius: 99 }} />
            </div>
            <strong style={{ textAlign: 'right', color: '#073b31' }}>{item.value}</strong>
          </div>
        )
      })}
    </div>
  )
}

export function TrendColumnChart({ items = [], emptyLabel = 'No bookings in this period.' }) {
  if (!items || items.length === 0) {
    return <p style={{ fontSize: 12.5, color: '#758a82', margin: '12px 0' }}>{emptyLabel}</p>
  }
  const max = Math.max(...items.map((i) => Number(i.value || 0)), 1)
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 150, paddingTop: 12 }}>
      {items.map((item) => {
        const pct = Math.max(6, Math.round((Number(item.value || 0) / max) * 100))
        return (
          <div key={item.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 16 }}>
            <span style={{ fontSize: 10.5, fontWeight: 600, color: '#073b31' }}>{item.value}</span>
            <div style={{ width: '100%', maxWidth: 36, height: `${pct}%`, background: '#00684f', borderRadius: '4px 4px 0 0' }} />
            <span style={{ fontSize: 10, color: '#758a82' }}>{item.label}</span>
          </div>
        )
      })}
    </div>
  )
}
