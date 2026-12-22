import { useCallback, useEffect, useState } from 'react'
import {
  Link,
  Navigate,
  NavLink,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import { LogOut, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import Brand from '../components/Brand'
import { EmptyState } from '../components/UI'
import {
  refreshAuthMe,
  requestPasswordReset,
  sendEmailOtp,
  signInWithPassword,
  signOutAccount,
  signUpWithPassword,
  updateAccountPassword,
  useAuth,
  verifyEmailOtp,
} from '../services/auth'
import { apiRequest } from '../services/api'
import { useServiceAreas } from '../services/locations'
import { money } from '../services/valuation'
import { ORDER_STATUS_META } from '../lib/order-state-machine'
import { brandName } from '../brand'

function Login() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const auth = useAuth()

  const initialMode = params.get('mode') === 'reset' ? 'update-password' : 'signin'
  const [mode, setMode] = useState(initialMode) // signin | signup | otp | forgot | update-password
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const next = params.get('next') || '/account'
  const destination =
    next.startsWith('/track') || next.startsWith('/account') || next.startsWith('/booking/') || next.startsWith('/sell')
      ? next
      : '/account'

  if (!auth.loading && auth.user && mode !== 'update-password') {
    return <Navigate replace to={destination} />
  }

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
    setInfo('')
    setLoading(true)
    try {
      if (mode === 'signin') {
        await signInWithPassword({ email, password })
        navigate(destination, { replace: true })
      } else if (mode === 'signup') {
        if (phone && !/^[6-9]\d{9}$/.test(phone)) {
          throw new Error('Enter a valid 10-digit Indian mobile number.')
        }
        const res = await signUpWithPassword({ email, password, fullName, phone })
        if (res.needsEmailVerification) {
          setInfo('Account created! Check your email inbox to confirm your address, then sign in.')
          setMode('signin')
        } else {
          navigate(destination, { replace: true })
        }
      } else if (mode === 'otp') {
        if (!otpSent) {
          await sendEmailOtp({ email })
          setOtpSent(true)
          setInfo('Verification code sent to your email address.')
        } else {
          await verifyEmailOtp({ email, token: otpCode })
          navigate(destination, { replace: true })
        }
      } else if (mode === 'forgot') {
        await requestPasswordReset({ email })
        setInfo('Password reset link sent. Open the link in your email to choose a new password.')
      } else if (mode === 'update-password') {
        await updateAccountPassword({ password })
        setInfo('Password updated successfully.')
        navigate('/account', { replace: true })
      }
    } catch (err) {
      setError(err?.message || 'Authentication failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="wrap page auth">
      <section className="panel">
        <Brand />
        <h1>
          {mode === 'signup'
            ? 'Create your account'
            : mode === 'otp'
              ? 'Sign in with email code'
              : mode === 'forgot'
                ? 'Reset password'
                : mode === 'update-password'
                  ? 'Choose a new password'
                  : 'Welcome back'}
        </h1>
        <p>
          {mode === 'signup'
            ? 'Track pickups, review final inspection offers, and manage payments securely.'
            : mode === 'forgot'
              ? 'Enter your account email and we will send a secure password recovery link.'
              : 'Sign in to access your SOREĽ bookings, final offers, and support tickets.'}
        </p>

        <div className="notice">
          <ShieldCheck size={20} />
          <span>Protected by Supabase Auth. Only you can view or approve offers on your bookings.</span>
        </div>

        {mode !== 'update-password' && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
            {[
              ['signin', 'Sign in'],
              ['signup', 'Create account'],
              ['otp', 'Email code'],
            ].map(([m, label]) => (
              <button
                key={m}
                type="button"
                className={mode === m ? 'button' : 'button secondary'}
                style={{ padding: '7px 12px', fontSize: 13 }}
                onClick={() => {
                  setMode(m)
                  setError('')
                  setInfo('')
                  setOtpSent(false)
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={onSubmit}>
          {mode === 'signup' && (
            <>
              <label>
                Full name
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </label>
              <label>
                Mobile number (10 digits)
                <input
                  required
                  type="tel"
                  inputMode="numeric"
                  pattern="[6-9][0-9]{9}"
                  maxLength={10}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                />
              </label>
            </>
          )}

          {mode !== 'update-password' && (
            <label>
              Email address
              <input
                autoFocus
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}

          {(mode === 'signin' || mode === 'signup' || mode === 'update-password') && (
            <label>
              {mode === 'update-password' ? 'New password' : 'Password'}
              <input
                required
                type="password"
                minLength={8}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}

          {mode === 'otp' && otpSent && (
            <label>
              6-digit verification code
              <input
                autoFocus
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
              />
            </label>
          )}

          {info && (
            <p className="notice" role="status">
              {info}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <button className="button" disabled={loading}>
            {loading
              ? 'Please wait...'
              : mode === 'signin'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Create account'
                  : mode === 'forgot'
                    ? 'Send reset link'
                    : mode === 'update-password'
                      ? 'Save new password'
                      : otpSent
                        ? 'Verify code & sign in'
                        : 'Email verification code'}
          </button>
        </form>

        {mode === 'signin' && (
          <button
            type="button"
            className="text-link"
            style={{ marginTop: 12 }}
            onClick={() => {
              setMode('forgot')
              setError('')
              setInfo('')
            }}
          >
            Forgot password?
          </button>
        )}
        {mode === 'forgot' && (
          <button
            type="button"
            className="text-link"
            style={{ marginTop: 12 }}
            onClick={() => {
              setMode('signin')
              setError('')
              setInfo('')
            }}
          >
            Back to sign in
          </button>
        )}
      </section>
    </div>
  )
}

const tabs = [
  ['', 'Overview'],
  ['orders', 'My orders'],
  ['profile', 'Profile'],
  ['addresses', 'Addresses'],
  ['payments', 'Payment history'],
  ['support', 'Support'],
]

function Dashboard({ auth, tab = '' }) {
  const navigate = useNavigate()
  const { districts, cities, pincodes } = useServiceAreas()

  const [orders, setOrders] = useState([])
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [addresses, setAddresses] = useState([])
  const [tickets, setTickets] = useState([])
  const [profileForm, setProfileForm] = useState({
    full_name: auth.profile?.full_name || '',
    phone: auth.profile?.phone || '',
  })
  const [addrForm, setAddrForm] = useState({
    label: 'Home',
    recipient_name: auth.profile?.full_name || '',
    phone: auth.profile?.phone || '',
    line1: '',
    landmark: '',
    district_id: '',
    city_id: '',
    pincode_id: '',
    is_default: true,
  })
  const [ticketForm, setTicketForm] = useState({
    subject: '',
    category: 'general',
    orderId: '',
    message: '',
  })
  const [replyDrafts, setReplyDrafts] = useState({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const title = tabs.find(([key]) => key === tab)?.[1]

  const loadAddresses = useCallback(async () => {
    try {
      const res = await apiRequest('/api/addresses')
      setAddresses(res || [])
    } catch {
      // Handled per tab
    }
  }, [])

  const loadTickets = useCallback(async () => {
    try {
      const res = await apiRequest('/api/support')
      setTickets(res || [])
    } catch {
      // Handled per tab
    }
  }, [])

  useEffect(() => {
    let active = true
    apiRequest('/api/bookings?limit=50')
      .then((res) => { if (active) setOrders(res?.items || []) })
      .catch((err) => { if (active) setError(err?.message || 'Unable to load bookings.') })
      .finally(() => { if (active) setOrdersLoading(false) })
    if (tab === 'addresses') {
      apiRequest('/api/addresses').then((res) => { if (active) setAddresses(res || []) }).catch(() => {})
    }
    if (tab === 'support') {
      apiRequest('/api/support').then((res) => { if (active) setTickets(res || []) }).catch(() => {})
    }
    return () => { active = false }
  }, [tab])

  if (!title) {
    return (
      <EmptyState
        title="Account page unavailable"
        action={<Link to="/account">Account overview</Link>}
      />
    )
  }

  async function saveProfile(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: { full_name: profileForm.full_name, phone: profileForm.phone },
      })
      await refreshAuthMe()
      setMessage('Profile saved.')
    } catch (err) {
      setError(err?.message || 'Could not update profile.')
    } finally {
      setBusy(false)
    }
  }

  async function addAddress(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest('/api/addresses', { method: 'POST', body: addrForm })
      setAddrForm({ ...addrForm, line1: '', landmark: '' })
      setMessage('Address saved.')
      await loadAddresses()
    } catch (err) {
      setError(err?.message || 'Could not save address.')
    } finally {
      setBusy(false)
    }
  }

  async function removeAddress(id) {
    try {
      await apiRequest(`/api/addresses?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadAddresses()
    } catch (err) {
      setError(err?.message || 'Could not delete address.')
    }
  }

  async function createTicket(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await apiRequest('/api/support', {
        method: 'POST',
        body: {
          ...ticketForm,
          orderId: ticketForm.orderId || null,
        },
      })
      setTicketForm({ subject: '', category: 'general', orderId: '', message: '' })
      setMessage('Support ticket created.')
      await loadTickets()
    } catch (err) {
      setError(err?.message || 'Could not create support ticket.')
    } finally {
      setBusy(false)
    }
  }

  async function sendTicketReply(ticketId) {
    const body = (replyDrafts[ticketId] || '').trim()
    if (!body) return
    setBusy(true)
    setError('')
    try {
      await apiRequest(`/api/support/${ticketId}/messages`, {
        method: 'POST',
        body: { body },
      })
      setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }))
      await loadTickets()
    } catch (err) {
      setError(err?.message || 'Could not send reply.')
    } finally {
      setBusy(false)
    }
  }

  const payments = orders.flatMap((o) =>
    (o.payments || []).map((p) => ({
      ...p,
      order_reference: o.order_reference,
      model_name: o.model_name_snapshot,
    }))
  )

  const addrCities = cities.filter((c) => c.district_id === addrForm.district_id)
  const addrPins = pincodes.filter((p) => p.city_id === addrForm.city_id)

  return (
    <div className="wrap page">
      <div className="page-head">
        <small>{brandName} · Account</small>
        <h1>{title}</h1>
        <p>{auth.profile?.full_name || auth.user?.email} · {auth.user?.email}</p>
      </div>
      <div className="dashboard">
        <nav className="side-nav" aria-label="Account">
          {tabs.map(([key, label]) => (
            <NavLink end to={key ? '/account/' + key : '/account'} key={key}>
              {label}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={async () => {
              await signOutAccount()
              navigate('/login')
            }}
          >
            <LogOut size={16} />
            Sign out
          </button>
        </nav>

        <section className="panel">
          {error && <p className="error" role="alert">{error}</p>}
          {message && <p className="notice" role="status">{message}</p>}

          {(!tab || tab === 'orders') && (
            <>
              <h2>{tab ? 'My orders' : 'Recent bookings'}</h2>
              {ordersLoading ? (
                <p>Loading your bookings...</p>
              ) : orders.length ? (
                (tab ? orders : orders.slice(0, 5)).map((o) => (
                  <Link
                    className="order-row"
                    to={'/track?order=' + o.order_reference}
                    key={o.id}
                  >
                    <div>
                      <b>{o.brand_name_snapshot} {o.model_name_snapshot}</b>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                        {o.order_reference} · Est. {money(o.estimated_price)}
                        {o.actual_purchase_price ? ` · Final offer ${money(o.actual_purchase_price)}` : ''}
                      </div>
                    </div>
                    <span>
                      {o.status === 'OFFER_SENT'
                        ? 'Action needed: Review final offer'
                        : ORDER_STATUS_META[o.status]?.label || o.status}
                    </span>
                  </Link>
                ))
              ) : (
                <EmptyState
                  title="No bookings yet"
                  action={
                    <Link to="/sell" className="button">
                      Sell a phone
                    </Link>
                  }
                >
                  Your smartphone buyback bookings will appear here.
                </EmptyState>
              )}
            </>
          )}

          {tab === 'profile' && (
            <form onSubmit={saveProfile}>
              <h2>Personal details</h2>
              <label>
                Full name
                <input
                  required
                  minLength={2}
                  value={profileForm.full_name}
                  onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                />
              </label>
              <label>
                Email
                <input value={auth.user?.email || ''} readOnly />
              </label>
              <label>
                Mobile number (10 digits)
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[6-9][0-9]{9}"
                  maxLength={10}
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value.replace(/\D/g, '') })}
                />
              </label>
              <button className="button" disabled={busy}>
                {busy ? 'Saving...' : 'Save changes'}
              </button>
            </form>
          )}

          {tab === 'addresses' && (
            <>
              <h2>Saved pickup addresses</h2>
              {addresses.length > 0 && (
                <div style={{ marginBottom: 18 }}>
                  {addresses.map((a) => (
                    <div key={a.id} className="order-row">
                      <div>
                        <b>{a.label} · {a.recipient_name}</b>
                        <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                          {a.line1}, {a.cities?.name}, {a.districts?.name} {a.pincodes?.code}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="button secondary"
                        style={{ padding: '6px 10px' }}
                        onClick={() => removeAddress(a.id)}
                        aria-label="Remove address"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <form onSubmit={addAddress} className="form-grid">
                <label>
                  Label
                  <input required value={addrForm.label} onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })} />
                </label>
                <label>
                  Recipient name
                  <input required value={addrForm.recipient_name} onChange={(e) => setAddrForm({ ...addrForm, recipient_name: e.target.value })} />
                </label>
                <label>
                  Phone
                  <input required pattern="[6-9][0-9]{9}" maxLength={10} value={addrForm.phone} onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value.replace(/\D/g, '') })} />
                </label>
                <label>
                  District
                  <select required value={addrForm.district_id} onChange={(e) => setAddrForm({ ...addrForm, district_id: e.target.value, city_id: '', pincode_id: '' })}>
                    <option value="">Select district</option>
                    {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </label>
                <label>
                  City
                  <select required disabled={!addrForm.district_id} value={addrForm.city_id} onChange={(e) => setAddrForm({ ...addrForm, city_id: e.target.value, pincode_id: '' })}>
                    <option value="">Select city</option>
                    {addrCities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <label>
                  Serviceable PIN code
                  <select required disabled={!addrForm.city_id} value={addrForm.pincode_id} onChange={(e) => setAddrForm({ ...addrForm, pincode_id: e.target.value })}>
                    <option value="">Select PIN</option>
                    {addrPins.map((p) => <option key={p.id} value={p.id}>{p.code} ({p.area_name})</option>)}
                  </select>
                </label>
                <label className="full">
                  Address
                  <input required minLength={5} value={addrForm.line1} onChange={(e) => setAddrForm({ ...addrForm, line1: e.target.value })} />
                </label>
                <button className="button" disabled={busy}>
                  <Plus size={15} /> Save address
                </button>
              </form>
            </>
          )}

          {tab === 'payments' &&
            (payments.length ? (
              payments.map((p) => (
                <div className="order-row" key={p.id}>
                  <div>
                    <b>{p.model_name} ({p.order_reference})</b>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      {p.method} · {p.is_manual ? 'Manual payout' : 'Gateway payout'}
                      {p.gateway_reference ? ` · Ref: ${p.gateway_reference}` : ''}
                    </div>
                  </div>
                  <b>{money(p.amount)} · {p.status}</b>
                </div>
              ))
            ) : (
              <EmptyState title="No payments yet">
                Completed payments recorded by SOREĽ will appear here.
              </EmptyState>
            ))}

          {tab === 'support' && (
            <>
              <h2>Support tickets</h2>
              <form onSubmit={createTicket} className="form-grid" style={{ marginBottom: 20 }}>
                <label>
                  Subject
                  <input
                    required
                    minLength={4}
                    value={ticketForm.subject}
                    onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                    placeholder="Brief summary of your question"
                  />
                </label>
                <label>
                  Related order (optional)
                  <select value={ticketForm.orderId} onChange={(e) => setTicketForm({ ...ticketForm, orderId: e.target.value })}>
                    <option value="">General inquiry</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.order_reference} — {o.model_name_snapshot}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="full">
                  Message
                  <textarea
                    required
                    minLength={5}
                    rows={3}
                    value={ticketForm.message}
                    onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })}
                    placeholder="How can our team help?"
                  />
                </label>
                <button className="button" disabled={busy}>
                  Submit support ticket
                </button>
              </form>

              {tickets.length === 0 ? (
                <EmptyState title="No support tickets">
                  Need help with a pickup, inspection, or payout? Open a ticket above.
                </EmptyState>
              ) : (
                tickets.map((t) => (
                  <div key={t.id} style={{ padding: '14px 0', borderTop: '1px solid var(--line)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      <strong>{t.ticket_number} · {t.subject}</strong>
                      <span>{t.status}</span>
                    </div>
                    {t.orders?.order_reference && (
                      <small style={{ color: 'var(--muted)' }}>Order: {t.orders.order_reference}</small>
                    )}
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {(t.support_messages || []).map((m) => (
                        <div key={m.id} className="notice" style={{ padding: '8px 12px' }}>
                          <div>
                            <small style={{ color: 'var(--muted)', display: 'block' }}>
                              {m.sender?.user_type === 'employee' ? 'SOREĽ Support' : 'You'} · {new Date(m.created_at).toLocaleString('en-IN')}
                            </small>
                            <span>{m.body}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    {t.status !== 'CLOSED' && (
                      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                        <input
                          style={{ flex: '1 1 200px' }}
                          aria-label={`Reply to support ticket ${t.ticket_number}`}
                          value={replyDrafts[t.id] || ''}
                          onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder="Write a reply..."
                        />
                        <button type="button" className="button secondary" disabled={busy} onClick={() => sendTicketReply(t.id)}>
                          Reply
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

export default function Account({ login }) {
  const { tab } = useParams()
  const auth = useAuth()
  if (login) return <Login />
  if (auth.loading) {
    return (
      <div className="wrap page">
        <div className="panel"><p>Loading your account...</p></div>
      </div>
    )
  }
  if (!auth.user) {
    return (
      <Navigate
        replace
        to={'/login?next=' + encodeURIComponent('/account' + (tab ? '/' + tab : ''))}
      />
    )
  }
  return (
    <Dashboard
      auth={auth}
      tab={tab}
      key={`${tab || 'overview'}-${auth.profile?.id || auth.user.id}-${auth.profile?.full_name || ''}`}
    />
  )
}
