import { useState } from 'react'
import {
  Link,
  Navigate,
  NavLink,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import { LogOut, ShieldCheck } from 'lucide-react'
import Brand from '../components/Brand'
import { EmptyState } from '../components/UI'
import {
  getOrders,
  read,
  save,
  session,
  setSession,
  stages,
} from '../services/demo'
import { money } from '../services/valuation'
import { brandName } from '../brand'
function Login() {
  const navigate = useNavigate(),
    [params] = useSearchParams()
  const [mobile, setMobile] = useState(''),
    [code, setCode] = useState(''),
    [sent, setSent] = useState(false),
    [error, setError] = useState('')
  const next = params.get('next') || '/account'
  const destination =
    next.startsWith('/track?') || next.startsWith('/account')
      ? next
      : '/account'
  if (session()) return <Navigate replace to={destination} />
  return (
    <div className="wrap page auth">
      <section className="panel">
        <Brand />
        <h1>{sent ? 'Enter demo code' : 'Welcome back'}</h1>
        <p>
          {sent
            ? 'Use the preview code for ' + mobile + '.'
            : 'Sign in to see your bookings and pickup details.'}
        </p>
        <div className="notice">
          <ShieldCheck size={20} />
          <span>
            Local demo access. Use a sample mobile number. No SMS is sent.
          </span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!sent) {
              setSent(true)
              setError('')
              return
            }
            if (code !== '246810') {
              setError('Enter the displayed demo code.')
              return
            }
            setSession(mobile)
            navigate(destination, { replace: true })
          }}
        >
          {sent ? (
            <>
              <p className="code">
                Demo code <b>246810</b>
              </p>
              <label>
                Verification code
                <input
                  autoFocus
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  autoComplete="one-time-code"
                />
              </label>
            </>
          ) : (
            <label>
              Mobile number
              <input
                required
                type="tel"
                autoComplete="tel-national"
                inputMode="numeric"
                pattern="[6-9][0-9]{9}"
                title="10-digit Indian mobile number"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="button">
            {sent ? 'Verify and sign in' : 'Continue with demo OTP'}
          </button>
        </form>
        {sent && (
          <button
            className="text-link"
            onClick={() => {
              setSent(false)
              setCode('')
              setError('')
            }}
          >
            Change mobile number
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
function Dashboard({ mobile, tab = '' }) {
  const orders = getOrders(mobile),
    payments = orders.filter((o) => o.stage === 8)
  const navigate = useNavigate()
  const [profile, setProfile] = useState(() =>
    read('profile:' + mobile, { name: '', email: '', address: '' }),
  )
  const [message, setMessage] = useState('')
  const title = tabs.find(([key]) => key === tab)?.[1]
  if (!title)
    return (
      <EmptyState
        title="Account page unavailable"
        action={<Link to="/account">Account overview</Link>}
      />
    )
  return (
    <div className="wrap page">
      <div className="page-head">
        <small>{brandName} · Demo account</small>
        <h1>{title}</h1>
        <p>{mobile}</p>
      </div>
      <div className="dashboard">
        <nav className="side-nav" aria-label="Account">
          {tabs.map(([key, label]) => (
            <NavLink end to={key ? '/account/' + key : '/account'} key={key}>
              {label}
            </NavLink>
          ))}
          <button
            onClick={() => {
              setSession(null)
              navigate('/login')
            }}
          >
            <LogOut size={16} />
            Sign out
          </button>
        </nav>
        <section className="panel">
          {(!tab || tab === 'orders') && (
            <>
              <h2>{tab ? 'Orders' : 'Recent bookings'}</h2>
              {orders.length ? (
                (tab ? orders : orders.slice(0, 3)).map((o) => (
                  <Link
                    className="order-row"
                    to={'/track?order=' + o.id}
                    key={o.id}
                  >
                    <b>{o.modelName}</b>
                    <span>
                      {stages[o.stage] ||
                        (o.stage === -1 ? 'Cancelled' : 'Rejected')}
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
                  Your demo bookings will appear here.
                </EmptyState>
              )}
            </>
          )}
          {(tab === 'profile' || tab === 'addresses') && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                save('profile:' + mobile, profile)
                setMessage('Saved to your demo account.')
              }}
            >
              <h2>
                {tab === 'profile'
                  ? 'Personal details'
                  : 'Saved pickup address'}
              </h2>
              {(tab === 'profile'
                ? [
                    ['name', 'Full name'],
                    ['email', 'Email'],
                  ]
                : [['address', 'Complete address']]
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type={key === 'email' ? 'email' : 'text'}
                    value={profile[key]}
                    onChange={(e) => {
                      setProfile({ ...profile, [key]: e.target.value })
                      setMessage('')
                    }}
                  />
                </label>
              ))}
              <button className="button">Save changes</button>
              <p role="status">{message}</p>
            </form>
          )}
          {tab === 'payments' &&
            (payments.length ? (
              payments.map((o) => (
                <div className="order-row" key={o.id}>
                  {o.modelName}
                  <b>{money(o.estimate.total)} · demo</b>
                </div>
              ))
            ) : (
              <EmptyState title="No payments yet">
                Completed demo payments will appear here.
              </EmptyState>
            ))}
          {tab === 'support' && (
            <>
              <h2>Booking support</h2>
              <p>Check pickup coverage or find help with a demo booking.</p>
              <Link className="button" to="/contact">
                Visit support
              </Link>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
export default function Account({ login }) {
  const { tab } = useParams()
  if (login) return <Login />
  if (!session())
    return (
      <Navigate
        replace
        to={'/login?next=' + encodeURIComponent('/account/' + (tab || ''))}
      />
    )
  return <Dashboard mobile={session()} tab={tab} key={tab} />
}
