import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Smartphone } from 'lucide-react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../services/api'

function bannerLink(value) {
  if (!value) return '/sell'
  try {
    const url = new URL(value, window.location.origin)
    if (url.origin === window.location.origin) return url.pathname + url.search + url.hash
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '/sell'
  } catch {
    return '/sell'
  }
}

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
  function move(offset) {
    setSelection(banners[(index + offset + banners.length) % banners.length].id)
  }

  return (
    <section className="home-banners" aria-label="Featured offers" aria-roledescription={banners.length > 1 ? 'carousel' : undefined}>
      <div className="banner-fallback" aria-hidden={banners.length > 0} inert={banners.length > 0}>{children}</div>
      {banners.map((banner, i) => {
        const href = bannerLink(banner.cta_href)
        return (
          <div className="hero cms-slide" key={banner.id} inert={i !== index}
            aria-hidden={i !== index} role="group" aria-label={`${i + 1} of ${banners.length}`}>
            <div className="hero-copy">
              <div className="hero-label"><span />Smartphone resale</div>
              <h1>{banner.title}</h1>
              {banner.subtitle && <p>{banner.subtitle}</p>}
              <div className="hero-actions">
                <Link className="button lime" to="/sell"><Smartphone size={18} aria-hidden="true" />
                  {href === '/sell' && banner.cta_label ? banner.cta_label : 'Sell your phone'}
                </Link>
                {href !== '/sell' && <Link className="button ghost" to={href}>{banner.cta_label || 'Learn more'}</Link>}
              </div>
            </div>
            <div className="banner-photo">
              {banner.image_url && <img key={banner.image_url} src={banner.image_url} alt=""
                onError={event => { event.currentTarget.hidden = true }} />}
            </div>
          </div>
        )
      })}
      {banners.length > 1 && <div className="banner-controls">
        <button type="button" aria-label="Previous banner" onClick={() => move(-1)}><ChevronLeft /></button>
        <span aria-live="polite">{index + 1} / {banners.length}</span>
        <button type="button" aria-label="Next banner" onClick={() => move(1)}><ChevronRight /></button>
      </div>}
    </section>
  )
}
