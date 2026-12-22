import { useEffect, useState } from 'react'
import { House, PackageSearch, Smartphone, Headphones, UserRound } from 'lucide-react'
import { Link, matchPath, useLocation } from 'react-router-dom'

const destinations = [
  { label: 'Home', to: '/', icon: House, paths: ['/'] },
  { label: 'Sell', to: '/sell', icon: Smartphone, paths: ['/sell/*'] },
  { label: 'Track', to: '/track', icon: PackageSearch, paths: ['/track', '/booking/:id'] },
  { label: 'Support', to: '/contact', icon: Headphones, paths: ['/contact'] },
  { label: 'Account', to: '/account', icon: UserRound, paths: ['/login', '/account/*'] },
]

export default function MobileNavigation({ signedIn }) {
  const { pathname } = useLocation()
  const [keyboardOpen, setKeyboardOpen] = useState(false)

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => {
      const editing = document.activeElement?.matches('input, textarea, [contenteditable="true"]')
      setKeyboardOpen(Boolean(editing && window.innerHeight - viewport.height > 100))
    }
    viewport.addEventListener('resize', update)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    return () => {
      viewport.removeEventListener('resize', update)
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', update)
    }
  }, [])

  if (keyboardOpen || matchPath('/sell/:brandId/:modelId/:step', pathname)) return null

  return (
    <nav className="mobile-navigation" aria-label="Customer shortcuts">
      {destinations.map(({ label, to, icon: Icon, paths }) => {
        const current = paths.some((path) => matchPath(path, pathname))
        const login = label === 'Account' && !signedIn
        return (
          <Link key={to} to={login ? '/login' : to}
            className={label === 'Sell' ? 'mobile-sell' : undefined}
            aria-label={login ? 'Account – sign in' : undefined}
            aria-current={current ? 'page' : undefined}>
            <span><Icon size={20} aria-hidden="true" /></span>
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
