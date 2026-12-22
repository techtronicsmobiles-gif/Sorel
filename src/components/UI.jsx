import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, Smartphone, X, LoaderCircle } from 'lucide-react'
import { brandName } from '../brand'
import Brand from './Brand'

export function Loading() {
  return (
    <div className="state" role="status">
      <Brand />
      <LoaderCircle className="spin" aria-hidden="true" />
      <p>Loading your page…</p>
      <div className="loading-skeleton" aria-hidden="true"><i/><i/><i/></div>
    </div>
  )
}
export function EmptyState({ title, children, action }) {
  return (
    <div className="state">
      <img src="/favicon.svg" width="32" height="32" alt={brandName} />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  )
}
export function SearchBox({ value, onChange, label }) {
  return (
    <label className="search">
      <Search size={20} />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange('')}
        >
          <X size={16} />
        </button>
      )}
    </label>
  )
}
export function DeviceImage({ model }) {
  const [failed, setFailed] = useState('')
  return model?.image_url && failed !== model.image_url ? (
    <img
      className="device-image"
      width="180"
      height="160"
      loading="lazy"
      decoding="async"
      src={model.image_url}
      alt={model.image_alt || model.name}
      onError={() => setFailed(model.image_url)}
    />
  ) : (
    <span className="device-placeholder">
      <Smartphone size={32} />
      <b>{brandName}</b>
      <small>Image pending</small>
    </span>
  )
}
export function BrandCard({ brand }) {
  return (
    <Link className="brand-card" to={'/sell/' + brand.id}>
      {brand.logo ? (
        <img alt={`${brand.name} logo`} src={brand.logo} loading="lazy" decoding="async" width="85" height="40" />
      ) : (
        <strong>{brand.name}</strong>
      )}
      <span>{brand.name}</span>
    </Link>
  )
}
export function ModelCard({ model }) {
  return (
    <Link className="model-card" to={'/sell/' + model.brandId + '/' + model.id}>
      <div className="device-frame">
        <DeviceImage model={model} />
      </div>
      <strong>{model.name}</strong>
      <span>Choose variant</span>
    </Link>
  )
}
