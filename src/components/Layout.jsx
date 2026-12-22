import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { MapPin, Menu, UserRound, X } from 'lucide-react'
import Brand from './Brand'
import MobileNavigation from './MobileNavigation'
import { Loading } from './UI'
import { brandName, brandDescription } from '../brand'
import { useAuth } from '../services/auth'
import { useCatalogue } from '../services/catalogue'
import { applyDocumentSeo, getRouteSeo } from '../lib/seo'

const nav = [
  ['/', 'Home'],
  ['/sell', 'Sell Phone'],
  ['/#how-it-works', 'How it works'],
  ['/track', 'Track order'],
  ['/contact', 'Contact'],
]

export default function Layout() {
  const { pathname, hash } = useLocation()
  const [open, setOpen] = useState(false)
  const { user } = useAuth()
  const { brands, models, faqs } = useCatalogue()
  const signedIn = Boolean(user)

  useEffect(() => {
    const origin =
      (import.meta.env.VITE_SITE_ORIGIN || '').trim() ||
      (typeof window !== 'undefined' ? window.location.origin : '')
    const seo = getRouteSeo(pathname, {
      origin,
      brandName,
      brandDescription,
      brands,
      models,
      faqs,
    })
    applyDocumentSeo(seo)
  }, [pathname, brands, models, faqs])

  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0)
      return undefined
    }
    const frame = requestAnimationFrame(() =>
      document.getElementById(hash.slice(1))?.scrollIntoView(),
    )
    return () => cancelAnimationFrame(frame)
  }, [pathname, hash])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => setOpen(false)

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {open && (
        <div
          className="nav-backdrop"
          onClick={close}
          aria-hidden="true"
        />
      )}
      <header className="site-header">
        <div className="wrap header-inner">
          <Link to="/" aria-label={brandName + ' home'} onClick={close}>
            <Brand />
          </Link>
          <nav
            id="main-nav"
            className={open ? 'nav open' : 'nav'}
            aria-label="Main navigation"
          >
            {nav.map(([to, label]) => (
              <NavLink
                key={to}
                end={to === '/'}
                to={to}
                onClick={close}
                className={({ isActive }) =>
                  isActive && (hash ? to.endsWith(hash) : !to.includes('#'))
                    ? 'current'
                    : ''
                }
              >
                {label}
              </NavLink>
            ))}
            <Link className="button nav-sell-mobile" to="/sell" onClick={close}>
              Sell your phone
            </Link>
          </nav>
          <div className="nav-actions">
            <span className="region">
              <MapPin size={16} aria-hidden="true" />
              Tamil Nadu
            </span>
            <Link
              to={signedIn ? '/account' : '/login'}
              className="login"
              onClick={close}
            >
              <UserRound size={17} aria-hidden="true" />
              {signedIn ? 'Account' : 'Login'}
            </Link>
            <Link className="button header-sell" to="/sell" onClick={close}>
              Sell your phone
            </Link>
            <button
              type="button"
              className="menu icon-button"
              aria-expanded={open}
              aria-controls="main-nav"
              aria-label={open ? 'Close menu' : 'Open menu'}
              onClick={() => setOpen(!open)}
            >
              {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex="-1">
        <Suspense fallback={<Loading />}><Outlet /></Suspense>
      </main>
      <footer className="footer">
        <div className="wrap footer-inner">
          <div>
            <Link to="/">
              <Brand />
            </Link>
            <p>Smartphone buyback across Tamil Nadu.</p>
          </div>
          <nav aria-label="Footer">
            <Link to="/sell">Sell your phone</Link>
            <Link to="/track">Track order</Link>
            <Link to="/contact">Support</Link>
            <Link to="/image-credits">Image credits</Link>
          </nav>
        </div>
      </footer>
      {!open && <MobileNavigation signedIn={signedIn} />}
    </>
  )
}
