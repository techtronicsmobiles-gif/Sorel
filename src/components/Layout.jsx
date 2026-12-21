import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { MapPin, Menu, UserRound, X } from 'lucide-react'
import Brand from './Brand'
import { pageTitle } from '../pageTitle'
import { Loading } from './UI'
import { brandName, brandDescription } from '../brand'
import { useAuth } from '../services/auth'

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
  const signedIn = Boolean(user)

  useEffect(() => {
    const title = pageTitle(pathname)
    document.title = title + ' | ' + brandName
    const ogTitle = document.querySelector('[property="og:title"]')
    if (ogTitle) ogTitle.content = document.title
    const description =
      pathname === '/'
        ? brandDescription
        : title + ' with ' + brandName + ' smartphone resale in Tamil Nadu.'
    const metaDesc = document.querySelector('[name="description"]')
    if (metaDesc) metaDesc.content = description
    const ogDesc = document.querySelector('[property="og:description"]')
    if (ogDesc) ogDesc.content = description
    if (!hash) window.scrollTo(0, 0)
    else {
      const frame = requestAnimationFrame(() =>
        document.getElementById(hash.slice(1))?.scrollIntoView(),
      )
      return () => cancelAnimationFrame(frame)
    }
  }, [pathname, hash])

  const close = () => setOpen(false)

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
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
          </nav>
          <div className="nav-actions">
            <span className="region">
              <MapPin size={16} />
              Tamil Nadu
            </span>
            <Link
              to={signedIn ? '/account' : '/login'}
              className="login"
              onClick={close}
            >
              <UserRound size={17} />
              {signedIn ? 'Account' : 'Login'}
            </Link>
            <Link className="button header-sell" to="/sell" onClick={close}>
              Sell your phone
            </Link>
            <button
              className="menu icon-button"
              aria-expanded={open}
              aria-controls="main-nav"
              aria-label={open ? 'Close menu' : 'Open menu'}
              onClick={() => setOpen(!open)}
            >
              {open ? <X /> : <Menu />}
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
            <Link to="/admin">Admin</Link>
            <Link to="/image-credits">Image credits</Link>
          </nav>
        </div>
      </footer>
    </>
  )
}
