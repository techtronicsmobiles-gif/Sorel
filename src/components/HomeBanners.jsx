import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../services/api'

import { bannerUrl } from '../lib/bannerUrl'

export default function HomeBanners({ children }) {
  const [banners, setBanners] = useState([])
  const [selection, setSelection] = useState(null)
  useEffect(() => {
    let mounted = true
    let pending = false
    async function refresh() {
      if (pending || document.hidden) return
      pending = true
      try {
        const content = await apiRequest('/api/public/content', { auth: false })
        if (mounted) setBanners(content.banners.filter(b => b.is_active && b.placement === 'home_hero'))
      } catch {
        // Keep the last successful slides, or the branded hero on first load.
      } finally {
        pending = false
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      mounted = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const index = Math.max(0, banners.findIndex(b => b.id === selection))
  const [paused, setPaused] = useState(false)
  const [touching, setTouching] = useState(false)
  const touchStart = useRef(null)
  const suppressClick = useRef(false)
  const multiple = banners.length > 1

  useEffect(() => {
    if (!multiple || paused || touching || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setSelection(banners[(index + 1) % banners.length].id)
    }, 5500)
    return () => window.clearInterval(timer)
  }, [banners, index, multiple, paused, touching])

  function move(offset) {
    setSelection(banners[(index + offset + banners.length) % banners.length].id)
  }

  function finishSwipe(event) {
    setTouching(false)
    const start = touchStart.current
    touchStart.current = null
    if (!start || !multiple) return
    const end = event
    suppressClick.current = Date.now() - start.time > 450
    const distance = end.clientX - start.clientX
    if (Math.abs(distance) > Math.max(40, Math.abs(end.clientY - start.clientY))) {
      suppressClick.current = true
      move(distance < 0 ? 1 : -1)
    }
  }

  if (!banners.length) return children

  return (
    <section className="home-banners" aria-label="Featured offers" aria-roledescription={multiple ? 'carousel' : undefined}>
      <div className="banner-window"
        tabIndex={multiple ? 0 : undefined}
        onFocus={event => setPaused(event.target.matches(':focus-visible'))}
        onBlur={() => setPaused(false)}
        onKeyDown={event => {
          if (multiple && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
            event.preventDefault()
            move(event.key === 'ArrowRight' ? 1 : -1)
          }
        }}
        onDragStart={event => event.preventDefault()}
        onContextMenu={event => { if (touchStart.current) event.preventDefault() }}
        onPointerDown={event => {
          if (!multiple || !event.isPrimary || event.button !== 0) return
          event.target.setPointerCapture(event.pointerId)
          touchStart.current = { clientX: event.clientX, clientY: event.clientY, time: Date.now() }
          suppressClick.current = false
          setTouching(true)
        }}
        onPointerCancel={() => { touchStart.current = null; setTouching(false) }}
        onPointerUp={finishSwipe}
        onClickCapture={event => {
          if (event.detail && suppressClick.current) {
            event.preventDefault()
            event.stopPropagation()
            suppressClick.current = false
          }
        }}>
        <div className="banner-track" style={{ transform: 'translateX(-' + index * 100 + '%)' }}>
          {banners.map((banner, i) => <BannerSlide key={banner.id} banner={banner} active={i === index} />)}
        </div>
      </div>
    </section>
  )
}

function BannerSlide({ banner, active }) {
  const href = bannerUrl(banner.banner_href ?? banner.cta_href ?? '/sell')
  const buttons = [
    [banner.cta_label, bannerUrl(banner.cta_href)],
    [banner.secondary_cta_label, bannerUrl(banner.secondary_cta_href)],
  ].filter(([label, link]) => label?.trim() && link)
  const title = banner.title?.trim()
  const subtitle = banner.subtitle?.trim()
  const image = bannerUrl(banner.image_url)

  return (
    <div className="hero cms-slide" inert={!active} aria-hidden={!active}>
      {image && <img className="banner-photo" key={image} fetchPriority={active ? 'high' : 'low'} src={image} alt=""
        onError={event => { event.currentTarget.hidden = true }} />}
      {href && <Link className="banner-surface" to={href} aria-label={title || subtitle || 'Open featured offer at ' + href} />}
      {(title || subtitle || buttons.length > 0) && <div className="hero-copy">
        {title && <h1>{title}</h1>}
        {subtitle && <p>{subtitle}</p>}
        {buttons.length > 0 && <div className="hero-actions">
          {buttons.map(([label, to], i) => <Link key={i} className={'button ' + (i ? 'ghost' : 'lime')} to={to}>{label}</Link>)}
        </div>}
      </div>}
    </div>
  )
}
