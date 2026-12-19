import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, ShoppingBag, Truck, ClipboardCheck, Users, Smartphone,
  Layers, Cpu, HelpCircle, IndianRupee, MapPin, Hash, UserCog, Shield,
  Package, CreditCard, Receipt, BarChart3, LifeBuoy, Image, MessageSquare,
  Settings, FileText, LogOut, Menu,
} from 'lucide-react'
import { getSupabaseClient } from '../lib/supabase/browser'
import { apiRequest } from '../services/api'
import {
  AdminDashboardView,
  AdminOrdersView,
  AdminOrderDetailView,
  AdminInspectionsView,
  AdminPickupsView,
  AdminPaymentsView,
  AdminGenericResourceView,
} from './AdminModules'
import { formatINR } from '../lib/pricing'
import './admin.css'

const NAV = [
  { group: 'Operations', items: [
    { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/admin/orders', label: 'Orders', icon: ShoppingBag },
    { to: '/admin/pickups', label: 'Pickups', icon: Truck },
    { to: '/admin/inspections', label: 'Inspections', icon: ClipboardCheck },
    { to: '/admin/customers', label: 'Customers', icon: Users },
    { to: '/admin/support', label: 'Support', icon: LifeBuoy },
  ]},
  { group: 'Catalogue & Pricing', items: [
    { to: '/admin/brands', label: 'Brands', icon: Smartphone },
    { to: '/admin/models', label: 'Models', icon: Layers },
    { to: '/admin/variants', label: 'Variants', icon: Cpu },
    { to: '/admin/assessment-questions', label: 'Questions', icon: HelpCircle },
    { to: '/admin/pricing', label: 'Pricing', icon: IndianRupee },
  ]},
  { group: 'Finance & Inventory', items: [
    { to: '/admin/payments', label: 'Payments', icon: CreditCard },
    { to: '/admin/inventory', label: 'Inventory', icon: Package },
    { to: '/admin/expenses', label: 'Expenses', icon: Receipt },
    { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
  ]},
  { group: 'Territory & Governance', items: [
    { to: '/admin/locations', label: 'Locations', icon: MapPin },
    { to: '/admin/pincodes', label: 'Pincodes', icon: Hash },
    { to: '/admin/employees', label: 'Employees', icon: UserCog },
    { to: '/admin/roles', label: 'Roles & RBAC', icon: Shield },
    { to: '/admin/banners', label: 'Banners', icon: Image },
    { to: '/admin/faqs', label: 'FAQs', icon: MessageSquare },
    { to: '/admin/settings', label: 'Settings', icon: Settings },
    { to: '/admin/audit-logs', label: 'Audit Logs', icon: FileText },
  ]},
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
      setError('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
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
      if (me?.profile?.user_type !== 'employee') {
        await supabase.auth.signOut()
        setError('Forbidden: This account does not have SOREĽ employee access.')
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
    <div className="sorel-admin-login">
      <div className="sorel-admin-card" style={{ width: '100%', maxWidth: 420 }}>
        <h2>SOREĽ Admin Portal</h2>
        <p style={{ marginTop: '0.25rem', marginBottom: '1rem', fontSize: '0.88rem' }}>
          Server-enforced RBAC · MFA enforced for privileged roles
        </p>
        {error && <div className="sorel-admin-error" style={{ marginBottom: '1rem' }}>{error}</div>}
        <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.85rem' }}>
          <label>Work Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>Password<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <button className="sorel-admin-btn" type="submit" disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In to Admin'}
          </button>
        </form>
        <p style={{ marginTop: '1rem', fontSize: '0.82rem' }}>
          <Link to="/" style={{ color: '#00684f' }}>← Return to SOREĽ Customer Website</Link>
        </p>
      </div>
    </div>
  )
}

function AdminWorkspace() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [me, setMe] = useState(null)

  useEffect(() => {
    apiRequest('/api/auth/me').then(setMe).catch(() => setMe(null))
  }, [])

  async function signOut() {
    const supabase = getSupabaseClient()
    if (supabase) await supabase.auth.signOut()
    navigate('/admin/login')
  }

  return (
    <div className="sorel-admin">
      <aside className={`sorel-admin-sidebar ${open ? 'open' : ''}`}>
        <div className="sorel-admin-brand">
          <img src="/favicon.svg" alt="" />
          <span>SOREĽ Admin</span>
        </div>
        <nav className="sorel-admin-nav">
          {NAV.map((g) => (
            <div key={g.group}>
              <div className="sorel-admin-nav-group">{g.group}</div>
              {g.items.map((item) => (
                <NavLink key={item.to} to={item.to} onClick={() => setOpen(false)}>
                  <item.icon size={15} /> {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div style={{ padding: '0.9rem', borderTop: '1px solid rgba(255,255,255,0.12)', fontSize: '0.78rem' }}>
          <div><strong>{me?.profile?.full_name || 'Staff Session'}</strong></div>
          <div style={{ opacity: 0.75 }}>{(me?.roles || []).join(', ') || 'Verify auth'}</div>
          <button className="sorel-admin-btn secondary" style={{ width: '100%', marginTop: '0.6rem' }} onClick={signOut}>
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </aside>

      <div className="sorel-admin-main">
        <header className="sorel-admin-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button className="sorel-admin-btn secondary" onClick={() => setOpen(!open)} aria-label="Toggle menu">
              <Menu size={16} />
            </button>
            <strong>SOREĽ Operations &amp; Administration</strong>
          </div>
          <Link to="/" className="sorel-admin-btn secondary">Customer Site</Link>
        </header>

        <main className="sorel-admin-content">
          <Routes>
            <Route index element={<Navigate replace to="dashboard" />} />
            <Route path="dashboard" element={<AdminDashboardView />} />
            <Route path="orders" element={<AdminOrdersView />} />
            <Route path="orders/:id" element={<AdminOrderDetailView />} />
            <Route path="inspections" element={<AdminInspectionsView />} />
            <Route path="pickups" element={<AdminPickupsView />} />
            <Route path="payments" element={<AdminPaymentsView />} />
            <Route path="customers" element={
              <AdminGenericResourceView
                endpoint="/api/admin/customers"
                title="Customers"
                columns={[
                  { label: 'Name', render: (r) => r.full_name },
                  { label: 'Email', render: (r) => r.email || '—' },
                  { label: 'Phone', render: (r) => r.phone || '—' },
                  { label: 'Orders', render: (r) => (r.orders || []).length },
                ]}
              />
            } />
            <Route path="brands" element={
              <AdminGenericResourceView
                endpoint="/api/admin/catalogue?resource=brands"
                title="Brands"
                createConfig={{
                  heading: 'Add Brand',
                  postUrl: '/api/admin/catalogue',
                  initial: { name: '', slug: '', logo_url: '' },
                  fields: [
                    { key: 'name', placeholder: 'Brand Name', required: true },
                    { key: 'slug', placeholder: 'slug (e.g. apple)', required: true },
                    { key: 'logo_url', placeholder: 'Approved Logo URL' },
                  ],
                  buildBody: (f) => ({ resource: 'brands', payload: f }),
                }}
                columns={[
                  { label: 'Brand', render: (r) => r.name },
                  { label: 'Slug', render: (r) => r.slug },
                  { label: 'Active', render: (r) => (r.is_active ? 'Yes' : 'No') },
                ]}
              />
            } />
            <Route path="models" element={
              <AdminGenericResourceView
                endpoint="/api/admin/catalogue?resource=models"
                title="Models"
                columns={[
                  { label: 'Brand', render: (r) => r.brands?.name },
                  { label: 'Model', render: (r) => r.name },
                  { label: 'Slug', render: (r) => r.slug },
                  { label: 'Active', render: (r) => (r.is_active ? 'Yes' : 'No') },
                ]}
              />
            } />
            <Route path="variants" element={
              <AdminGenericResourceView
                endpoint="/api/admin/catalogue?resource=variants"
                title="Variants"
                columns={[
                  { label: 'SKU', render: (r) => r.sku },
                  { label: 'Model', render: (r) => `${r.device_models?.brands?.name || ''} ${r.device_models?.name || ''}` },
                  { label: 'Label', render: (r) => r.label },
                  { label: 'Base Price', render: (r) => formatINR(r.base_price) },
                ]}
              />
            } />
            <Route path="assessment-questions" element={
              <AdminGenericResourceView
                endpoint="/api/admin/catalogue?resource=questions"
                title="Assessment Questions"
                columns={[
                  { label: 'Code', render: (r) => r.code },
                  { label: 'Category', render: (r) => r.category },
                  { label: 'Question', render: (r) => r.question_text },
                  { label: 'Options', render: (r) => (r.assessment_options || []).length },
                ]}
              />
            } />
            <Route path="pricing" element={
              <AdminGenericResourceView
                endpoint="/api/admin/pricing"
                title="Pricing Versions"
                createConfig={{
                  heading: 'Create Draft Pricing Version',
                  initial: { name: '', notes: '' },
                  fields: [
                    { key: 'name', placeholder: 'Version Name', required: true },
                    { key: 'notes', placeholder: 'Notes' },
                  ],
                }}
                columns={[
                  { label: 'Version', render: (r) => `v${r.version_number}` },
                  { label: 'Name', render: (r) => r.name },
                  { label: 'Status', render: (r) => <span className="sorel-admin-badge">{r.status}</span> },
                ]}
              />
            } />
            <Route path="locations" element={
              <AdminGenericResourceView
                endpoint="/api/admin/locations"
                title="Operational Districts"
                columns={[
                  { label: 'Code', render: (r) => r.code },
                  { label: 'District', render: (r) => r.name },
                  { label: 'Active', render: (r) => (r.is_active ? 'Yes' : 'No') },
                ]}
              />
            } />
            <Route path="pincodes" element={
              <AdminGenericResourceView
                endpoint="/api/admin/locations"
                title="Serviceable Pincodes"
                columns={[
                  { label: 'Code', render: (r) => r.code },
                  { label: 'Area', render: (r) => r.area_name || r.name },
                  { label: 'Status', render: (r) => (r.is_serviceable === false ? 'Paused' : 'Serviceable') },
                ]}
              />
            } />
            <Route path="employees" element={
              <AdminGenericResourceView
                endpoint="/api/admin/employees"
                title="Employees"
                columns={[
                  { label: 'Name', render: (r) => r.full_name },
                  { label: 'Email', render: (r) => r.email },
                  { label: 'Roles', render: (r) => (r.user_roles || []).map((u) => u.roles?.name).join(', ') },
                  { label: 'MFA', render: (r) => (r.mfa_enforced ? 'Enforced' : 'Optional') },
                ]}
              />
            } />
            <Route path="roles" element={
              <AdminGenericResourceView
                endpoint="/api/admin/roles"
                title="Roles & RBAC"
                columns={[
                  { label: 'Role', render: (r) => r.name },
                  { label: 'Code', render: (r) => r.code },
                  { label: 'City-Scoped', render: (r) => (r.requires_city_scope ? 'Yes' : 'Global') },
                  { label: 'MFA Required', render: (r) => (r.requires_mfa ? 'Yes' : 'No') },
                ]}
              />
            } />
            <Route path="inventory" element={
              <AdminGenericResourceView
                endpoint="/api/admin/inventory"
                title="Inventory"
                columns={[
                  { label: 'SKU', render: (r) => r.sku_code },
                  { label: 'Device', render: (r) => `${r.device_models?.brands?.name || ''} ${r.device_models?.name || ''}` },
                  { label: 'Acquired', render: (r) => formatINR(r.acquired_price) },
                  { label: 'Status', render: (r) => <span className="sorel-admin-badge">{r.status}</span> },
                ]}
              />
            } />
            <Route path="expenses" element={
              <AdminGenericResourceView
                endpoint="/api/admin/expenses"
                title="Expenses"
                createConfig={{
                  heading: 'Record Expense',
                  initial: { category: 'refurbishment', description: '', amount: '' },
                  fields: [
                    { key: 'category', placeholder: 'Category (repair/refurbishment/logistics)', required: true },
                    { key: 'description', placeholder: 'Description', required: true },
                    { key: 'amount', type: 'number', placeholder: 'Amount INR', required: true },
                  ],
                  buildBody: (f) => ({ ...f, amount: Number(f.amount) }),
                }}
                columns={[
                  { label: 'Date', render: (r) => r.incurred_on },
                  { label: 'Category', render: (r) => r.category },
                  { label: 'Description', render: (r) => r.description },
                  { label: 'Amount', render: (r) => formatINR(r.amount) },
                ]}
              />
            } />
            <Route path="reports" element={
              <AdminGenericResourceView
                endpoint="/api/admin/reports"
                title="Reports"
                columns={[
                  { label: 'Order Ref', render: (r) => r.order_reference },
                  { label: 'District', render: (r) => r.districts?.name },
                  { label: 'Status', render: (r) => r.status },
                  { label: 'Estimated', render: (r) => formatINR(r.estimated_price) },
                ]}
              />
            } />
            <Route path="support" element={
              <AdminGenericResourceView
                endpoint="/api/admin/support"
                title="Support Tickets"
                columns={[
                  { label: 'Ticket #', render: (r) => r.ticket_number },
                  { label: 'Customer', render: (r) => r.customer?.full_name },
                  { label: 'Subject', render: (r) => r.subject },
                  { label: 'Status', render: (r) => <span className="sorel-admin-badge">{r.status}</span> },
                ]}
              />
            } />
            <Route path="banners" element={
              <AdminGenericResourceView
                endpoint="/api/admin/cms?resource=banners"
                title="Banners"
                columns={[
                  { label: 'Title', render: (r) => r.title },
                  { label: 'Placement', render: (r) => r.placement },
                  { label: 'Active', render: (r) => (r.is_active ? 'Yes' : 'No') },
                ]}
              />
            } />
            <Route path="faqs" element={
              <AdminGenericResourceView
                endpoint="/api/admin/cms?resource=faqs"
                title="FAQs"
                columns={[
                  { label: 'Category', render: (r) => r.category },
                  { label: 'Question', render: (r) => r.question },
                  { label: 'Active', render: (r) => (r.is_active ? 'Yes' : 'No') },
                ]}
              />
            } />
            <Route path="settings" element={
              <AdminGenericResourceView
                endpoint="/api/admin/settings"
                title="Admin Settings"
                createConfig={{
                  heading: 'Update Setting',
                  method: 'PATCH',
                  initial: { key: '', value: '', description: '' },
                  fields: [
                    { key: 'key', placeholder: 'Key', required: true },
                    { key: 'value', placeholder: 'Value', required: true },
                    { key: 'description', placeholder: 'Description' },
                  ],
                }}
                columns={[
                  { label: 'Key', render: (r) => r.key },
                  { label: 'Value', render: (r) => JSON.stringify(r.value) },
                  { label: 'Description', render: (r) => r.description },
                ]}
              />
            } />
            <Route path="audit-logs" element={
              <AdminGenericResourceView
                endpoint="/api/admin/audit-logs"
                title="Immutable Audit Logs"
                columns={[
                  { label: 'UTC Timestamp', render: (r) => r.created_at },
                  { label: 'Actor', render: (r) => r.actor?.full_name || r.actor_role || 'System' },
                  { label: 'Action', render: (r) => r.action },
                  { label: 'Entity', render: (r) => `${r.entity_type} (${r.entity_id || '—'})` },
                ]}
              />
            } />
          </Routes>
        </main>
      </div>
    </div>
  )
}

export default function AdminPortal() {
  return (
    <Routes>
      <Route path="login" element={<AdminLogin />} />
      <Route path="*" element={<AdminWorkspace />} />
    </Routes>
  )
}
