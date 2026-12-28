import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, MapPin } from 'lucide-react'
import { useServiceAreas } from '../services/locations'

const preferenceKey = 'sorel.pickupCity'

export default function CityPicker() {
  const { loaded, cities, pincodes, serviceAreas } = useServiceAreas()
  const covered = new Set(pincodes.map((pin) => pin.city_id))
  const names = loaded
    ? cities.filter((city) => covered.has(city.id)).map((city) => city.name)
    : serviceAreas.map((area) => area.city)
  const options = [...new Set(names)].sort((a, b) => a.localeCompare(b))
  const [selected, setSelected] = useState(() => {
    try { return localStorage.getItem(preferenceKey) || '' } catch { return '' }
  })
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef(null)
  const trigger = useRef(null)
  const search = useRef(null)
  const current = options.includes(selected) ? selected : ''
  const matches = options.filter((name) => name.toLowerCase().includes(query.trim().toLowerCase()))

  useEffect(() => {
    if (!open) return
    search.current?.focus()
    function outside(event) {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  function choose(name) {
    setSelected(name)
    try { localStorage.setItem(preferenceKey, name) } catch { /* Keep the session selection. */ }
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <div className="city-picker" ref={root}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation()
          setOpen(false)
          trigger.current?.focus()
        }
      }}>
      <button type="button" className="city-trigger" ref={trigger} aria-expanded={open}
        aria-label={current ? 'Change pickup city, ' + current : 'Select pickup city'}
        onClick={() => { setQuery(''); setOpen(!open) }}>
        <MapPin size={16} /><span>{current || 'City'}</span><ChevronDown size={14} />
      </button>
      {open && <div className="city-panel">
        <input ref={search} type="search" aria-label="Search pickup cities" placeholder="Search city"
          value={query} onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') root.current.querySelector('.city-options button')?.focus()
            if (event.key === 'Enter' && matches.length === 1) choose(matches[0])
          }} />
        <div className="city-options">
          {matches.map((name) => <button type="button" key={name} aria-pressed={name === current}
            onClick={() => choose(name)}>{name}{name === current && <Check size={16} />}</button>)}
          {!matches.length && <p role="status">No matching cities</p>}
        </div>
      </div>}
    </div>
  )
}
