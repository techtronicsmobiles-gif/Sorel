import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Headphones, Mail, MapPin, MessageSquare, PackageSearch, Phone } from 'lucide-react'
import { checkPincodeServiceability } from '../services/locations'
import { useCatalogue } from '../services/catalogue'
import { useAuth } from '../services/auth'
import './support.css'

export default function Contact() {
  const [pin, setPin] = useState('')
  const [result, setResult] = useState('')
  const [checking, setChecking] = useState(false)
  const { settings } = useCatalogue()
  const { user } = useAuth()
  const email = settings.support_email || 'support@sorel.in'
  const phone = settings.support_phone

  async function onCheck(event) {
    event.preventDefault()
    if (checking) return
    setChecking(true)
    setResult('')
    try {
      const response = await checkPincodeServiceability(pin)
      const area = response?.pincodeRecord
      const location = [...new Set([area?.area_name, area?.cities?.name, area?.districts?.name].filter(Boolean))].join(', ')
      setResult(response?.serviceable
        ? 'Pickup is available in ' + (location || pin) + '.'
        : 'Doorstep pickup is currently unavailable for ' + pin + '.')
    } catch (error) {
      setResult(error?.message || 'We could not check this PIN code. Please try again.')
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="wrap page support-page">
      <header className="support-heading">
        <Headphones size={26} aria-hidden="true" />
        <h1>Customer support</h1>
        <p>Get help with your booking or check where we collect phones.</p>
      </header>

      <div className="support-grid">
        <section className="support-card">
          <h2>Booking help</h2>
          <Link className="support-action" to="/track">
            <PackageSearch aria-hidden="true" />
            <span><strong>Track an order</strong><small>Check your pickup status and latest offer.</small></span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link className="support-action" to={user ? '/account/support' : '/login?next=/account/support'}>
            <MessageSquare aria-hidden="true" />
            <span><strong>Open a support ticket</strong><small>{user ? 'Message the team and follow your replies.' : 'Sign in to message the team about your booking.'}</small></span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </section>
        <section className="support-card pickup-check">
          <MapPin size={24} aria-hidden="true" />
          <h2>Check pickup coverage</h2>
          <form onSubmit={onCheck}>
            <label htmlFor="support-pin">Enter your 6-digit PIN code</label>
            <div className="support-pin-row">
              <input id="support-pin" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
                autoComplete="postal-code" placeholder="e.g. 629001" value={pin} readOnly={checking}
                onChange={event => { setPin(event.target.value.replace(/\D/g, '')); setResult('') }} />
              <button className="button" disabled={checking}>{checking ? 'Checking...' : 'Check availability'}</button>
            </div>
            <p className="support-result" role="status">{result}</p>
          </form>
        </section>
      </div>

      <section className="support-desk">
        <h2>Contact the team</h2>
        <a href={'mailto:' + email}><Mail size={18} aria-hidden="true" />{email}</a>
        {phone && <a href={'tel:' + phone.replace(/[^+0-9]/g, '')}><Phone size={18} aria-hidden="true" />{phone}</a>}
      </section>
    </div>
  )
}
