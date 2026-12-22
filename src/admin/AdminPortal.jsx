import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, ShoppingBag, Truck, ClipboardCheck, Users, Package,
  Smartphone, Layers, Cpu, HelpCircle, IndianRupee, MapPin, Building2,
  Hash, Clock, CreditCard, Wallet, Receipt, BarChart3, UserCog, Shield,
  Image as ImageIcon, MessageSquare, LifeBuoy, Settings, FileText, Activity,
  LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, Bell, ExternalLink,
} from 'lucide-react'
import { getSupabaseClient } from '../lib/supabase/browser'
import { apiRequest } from '../services/api'
import { ToastProvider } from './components/AdminUI'
import { AdminAuthContext } from './components/adminHooks'
import DashboardView from './views/DashboardView'
import { OrdersListView, OrderDetailView } from './views/OrdersViews'
import { BrandsView, SeriesView, ModelsView, VariantsView, QuestionsView, PricingView } from './views/CatalogueViews'
import { DistrictsView, CitiesView, PincodesView, SlotsView } from './views/NetworkViews'
import { PickupsView, InspectionsView, CustomersView, InventoryView } from './views/OperationsViews'
import {
  PaymentsView, ExpensesView, ReportsView, EmployeesView, RolesView,
  BannersView, FaqsView, SupportView, SettingsView, AuditLogsView, SystemHealthView,
} from './views/BusinessViews'
import './admin.css'

const NAV_SECTIONS = [
  {
    title: 'Overview',
    items: [
      { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ],
  },
  {
    title: 'Operations',
    items: [
      { to: '/admin/orders', label: 'All Bookings', icon: ShoppingBag },
      { to: '/admin/pickups', label: 'Pickup Management', icon: Truck },
      { to: '/admin/inspections', label: 'Inspections', icon: ClipboardCheck },
      { to: '/admin/customers', label: 'Customers', icon: Users },
      { to: '/admin/inventory', label: 'Inventory', icon: Package },
    ],
  },
  {
    title: 'Catalogue',
    items: [
      { to: '/admin/brands', label: 'Brands', icon: Smartphone },
      { to: '/admin/series', label: 'Mobile Series', icon: Layers },
      { to: '/admin/models', label: 'Mobile Models', icon: Smartphone },
      { to: '/admin/variants', label: 'Device Variants', icon: Cpu },
      { to: '/admin/assessment-questions', label: 'Assessment Questions', icon: HelpCircle },
      { to: '/admin/pricing', label: 'Pricing', icon: IndianRupee },
    ],
  },
  {
    title: 'Service Network',
    items: [
      { to: '/admin/locations', label: 'States & Districts', icon: MapPin },
      { to: '/admin/cities', label: 'Cities & Towns', icon: Building2 },
      { to: '/admin/pincodes', label: 'Pincodes', icon: Hash },
      { to: '/admin/pickup-slots', label: 'Pickup Slots', icon: Clock },
    ],
  },
  {
    title: 'Finance',
    items: [
      { to: '/admin/payments', label: 'Payments', icon: CreditCard },
      { to: '/admin/payouts', label: 'Payouts', icon: Wallet },
      { to: '/admin/expenses', label: 'Expenses', icon: Receipt },
      { to: '/admin/reports', label: 'Financial Reports', icon: BarChart3 },
    ],
  },
  {
    title: 'Team',
    items: [
      { to: '/admin/employees', label: 'Employees', icon: UserCog },
      { to: '/admin/roles', label: 'Roles & Permissions', icon: Shield },
    ],
  },
  {
    title: 'Website Management',
    items: [
      { to: '/admin/banners', label: 'Banners', icon: ImageIcon },
      { to: '/admin/faqs', label: 'FAQs', icon: MessageSquare },
      { to: '/admin/support', label: 'Support', icon: LifeBuoy },
      { to: '/admin/settings', label: 'Business Settings', icon: Settings },
    ],
  },
  {
    title: 'System',
    items: [
      { to: '/admin/audit-logs', label: 'Audit Logs', icon: FileText },
      { to: '/admin/system-health', label: 'System Health', icon: Activity },
    ],
  },
]

function AdminLogin() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    const supabase = getSupabaseClient()
    if (!supabase) {
      setError('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.')
      return
    }
    setLoading(true)
    const { error: authErr } = await supabase.auth.signInWithPassword({ email, password })
    if (authErr) {
      setLoading(false)
      setError(authErr.message)
      return
    }
    try {
      const me = await apiRequest('/api/auth/me')
      if (!me?.isEmployee && !me?.isAdmin) {
        await supabase.auth.signOut()
        setError('Access denied: This account does not have SOREĽ administrative access.')
        setLoading(false)
        return
      }
      navigate('/admin/dashboard', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="sa-root sa-login-screen">
      <div className="sa-login-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <img src="/favicon.svg" alt="SOREĽ" style={{ width: 32, height: 32 }} />
          <div>
            <strong style={{ fontSize: 17, color: '#073b31', display: 'block' }}>SOREĽ Admin</strong>
            <span style={{ fontSize: 11.5, color: '#758a82' }}>Operations &amp; Business Management</span>
          </div>
        </div>
        {error && <div className="sa-alert danger" style={{ marginBottom: 14 }}>{error}</div>}
        <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label className="sa-field">Work Email<input className="sa-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></label>
          <label className="sa-field">Password<input className="sa-input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="sa-btn" type="submit" disabled={loading} style={{ height: 38, marginTop: 4 }}>
            {loading ? 'Verifying credentials...' : 'Sign in to Admin Portal'}
          </button>
        </form>
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #e2e8e5', fontSize: 12, textAlign: 'center' }}>
          <Link to="/" style={{ color: '#00684f', fontWeight: 500 }}>← Back to SOREĽ Customer Website</Link>
        </div>
      </div>
    </div>
  )
}

function AdminShell() {
  const navigate = useNavigate()
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [quickSearch, setQuickSearch] = useState('')
  const [me, setMe] = useState(null)
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    // Ensure all /admin/* routes instruct search engines not to index
    let robots = document.querySelector('meta[name="robots"]')
    if (!robots) {
      robots = document.createElement('meta')
      robots.setAttribute('name', 'robots')
      document.head.appendChild(robots)
    }
    robots.setAttribute('content', 'noindex, nofollow')
    document.title = 'Admin Portal | SOREĽ'
  }, [])

  useEffect(() => {
    if (!mobileOpen) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  useEffect(() => {
    apiRequest('/api/auth/me')
      .then((res) => { setMe(res); setChecked(true) })
      .catch(() => { setMe(null); setChecked(true) })
  }, [])

  async function signOut() {
    const supabase = getSupabaseClient()
    if (supabase) await supabase.auth.signOut()
    navigate('/admin/login')
  }

  function handleQuickSearch(e) {
    e.preventDefault()
    if (quickSearch.trim()) {
      navigate(`/admin/orders?search=${encodeURIComponent(quickSearch.trim())}`)
      setQuickSearch('')
    }
  }

  if (checked && !me?.isEmployee && !me?.isAdmin) {
    return <Navigate replace to="/admin/login" />
  }

  const currentLabel =
    NAV_SECTIONS.flatMap((s) => s.items).find((i) => location.pathname.startsWith(i.to))?.label || 'Admin'

  return (
    <AdminAuthContext.Provider value={me}>
      <ToastProvider>
      <div className="sa-root">
        {mobileOpen && (
          <div
            className="sa-sidebar-backdrop"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        )}
        <aside className={`sa-sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
          <div className="sa-sidebar-header">
            <img src="/favicon.svg" alt="SOREĽ" />
            <div className="sa-brand-text">
              <strong>SOREĽ</strong>
              <span>Business Console</span>
            </div>
          </div>

          <nav className="sa-nav" aria-label="Admin Navigation">
            {NAV_SECTIONS.map((section) => (
              <div className="sa-nav-section" key={section.title}>
                <div className="sa-nav-label">{section.title}</div>
                {section.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) => `sa-nav-link ${isActive ? 'active' : ''}`}
                    title={collapsed ? item.label : undefined}
                  >
                    <item.icon size={15} />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
        </aside>

        <div className="sa-main">
          <header className="sa-topbar">
            <div className="sa-topbar-left">
              <button type="button" className="sa-btn sa-btn-ghost sa-btn-sm sa-mobile-toggle" onClick={() => setMobileOpen(!mobileOpen)} aria-label="Toggle menu" aria-expanded={mobileOpen}>
                <Menu size={16} />
              </button>
              <button type="button" className="sa-btn sa-btn-ghost sa-btn-sm sa-desktop-collapse" onClick={() => setCollapsed(!collapsed)} aria-label="Collapse sidebar">
                {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
              </button>
              <div className="sa-breadcrumb">
                <span>Admin</span>
                <span>/</span>
                <strong>{currentLabel}</strong>
              </div>
            </div>

            <div className="sa-topbar-right">
              <form className="sa-search-box" onSubmit={handleQuickSearch}>
                <Search size={14} />
                <input
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="Jump to bookings..."
                  aria-label="Global search"
                />
              </form>
              <Link to="/admin/orders" className="sa-btn sa-btn-ghost sa-btn-sm" title="Booking Alerts" aria-label="Booking Alerts">
                <Bell size={15} />
              </Link>
              <Link to="/" className="sa-btn sa-btn-secondary sa-btn-sm" title="Customer Website" aria-label="Customer Website">
                <ExternalLink size={13} /> <span className="sa-storefront-label">Storefront</span>
              </Link>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: 8, borderLeft: '1px solid #e2e8e5' }}>
                <div className="sa-user-meta" style={{ fontSize: 12, lineHeight: 1.2, textAlign: 'right' }}>
                  <div style={{ fontWeight: 600, color: '#0f1f1a' }}>{me?.profile?.full_name || 'Admin'}</div>
                  <div style={{ fontSize: 10.5, color: '#52665f' }}>{(me?.roles || ['super_admin'])[0]}</div>
                </div>
                <button type="button" className="sa-btn sa-btn-ghost sa-btn-sm" onClick={signOut} title="Sign Out" aria-label="Sign Out">
                  <LogOut size={15} />
                </button>
              </div>
            </div>
          </header>

          <main className="sa-content">
            <Routes>
              <Route index element={<Navigate replace to="dashboard" />} />
              <Route path="dashboard" element={<DashboardView />} />
              <Route path="orders" element={<OrdersListView />} />
              <Route path="orders/:id" element={<OrderDetailView />} />
              <Route path="pickups" element={<PickupsView />} />
              <Route path="inspections" element={<InspectionsView />} />
              <Route path="customers" element={<CustomersView />} />
              <Route path="inventory" element={<InventoryView />} />
              <Route path="brands" element={<BrandsView />} />
              <Route path="series" element={<SeriesView />} />
              <Route path="models" element={<ModelsView />} />
              <Route path="variants" element={<VariantsView />} />
              <Route path="assessment-questions" element={<QuestionsView />} />
              <Route path="pricing" element={<PricingView />} />
              <Route path="locations" element={<DistrictsView />} />
              <Route path="cities" element={<CitiesView />} />
              <Route path="pincodes" element={<PincodesView />} />
              <Route path="pickup-slots" element={<SlotsView />} />
              <Route path="payments" element={<PaymentsView title="Payments" />} />
              <Route path="payouts" element={<PaymentsView title="Payouts" />} />
              <Route path="expenses" element={<ExpensesView />} />
              <Route path="reports" element={<ReportsView />} />
              <Route path="employees" element={<EmployeesView />} />
              <Route path="roles" element={<RolesView />} />
              <Route path="banners" element={<BannersView />} />
              <Route path="faqs" element={<FaqsView />} />
              <Route path="support" element={<SupportView />} />
              <Route path="settings" element={<SettingsView />} />
              <Route path="audit-logs" element={<AuditLogsView />} />
              <Route path="system-health" element={<SystemHealthView />} />
            </Routes>
          </main>
        </div>
      </div>
    </ToastProvider>
    </AdminAuthContext.Provider>
  )
}

export default function AdminPortal() {
  useEffect(() => {
    let robots = document.querySelector('meta[name="robots"]')
    if (!robots) {
      robots = document.createElement('meta')
      robots.setAttribute('name', 'robots')
      document.head.appendChild(robots)
    }
    robots.setAttribute('content', 'noindex, nofollow')
    document.querySelector('link[rel="canonical"]')?.remove()
    document.getElementById('sorel-jsonld')?.remove()
  }, [])

  return (
    <Routes>
      <Route path="login" element={<AdminLogin />} />
      <Route path="*" element={<AdminShell />} />
    </Routes>
  )
}
