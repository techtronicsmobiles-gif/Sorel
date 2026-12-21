import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { checkPincodeServiceability } from '../services/locations'
import { useCatalogue } from '../services/catalogue'
import { useAuth } from '../services/auth'
import { brandName } from '../brand'

export default function Contact() {
  const [pin, setPin] = useState('')
  const [result, setResult] = useState('')
  const [checking, setChecking] = useState(false)
  const { settings } = useCatalogue()
  const { user } = useAuth()

  async function onCheck(e) {
    e.preventDefault()
    setChecking(true)
    setResult('')
    try {
      const res = await checkPincodeServiceability(pin.trim())
      if (res?.serviceable && res.pincodeRecord) {
        const area = res.pincodeRecord
        setResult(
          `Doorstep pickup is available in ${area.area_name || area.cities?.name} (${area.cities?.name}, ${area.districts?.name}).`
        )
      } else {
        setResult('This PIN code is currently outside our active doorstep pickup coverage.')
      }
    } catch (err) {
      setResult(err?.message || 'Unable to verify PIN code right now.')
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="wrap page">
      <div className="page-head">
        <small>{brandName} · Support</small>
        <h1>Contact &amp; pickup support</h1>
        <p>
          Verify live doorstep pickup availability or reach our support team for your booking.
        </p>
      </div>
      <div className="two-up">
        <section className="panel">
          <MapPin className="green" />
          <h2>Check your PIN code</h2>
          <p>Enter your 6-digit PIN code to verify live SOREĽ doorstep pickup coverage.</p>
          <form onSubmit={onCheck}>
            <label>
              PIN code
              <input
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/g, '').slice(0, 6))
                  setResult('')
                }}
              />
            </label>
            <button className="button" disabled={checking}>
              {checking ? 'Checking...' : 'Check availability'}
            </button>
            <p role="status">{result}</p>
          </form>
        </section>
        <section className="panel">
          <h2>Booking help &amp; support</h2>
          <p>
            Track pickup status, review your final offer, reschedule before collection, or open a support ticket.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link className="button secondary" to="/track">
              Track an order
            </Link>
            <Link className="button" to={user ? '/account/support' : '/login?next=/account/support'}>
              Open support ticket
            </Link>
          </div>
          <hr />
          <h3>Support desk</h3>
          <p>
            Email: <strong>{settings.support_email || 'support@sorel.in'}</strong>
            <br />
            Phone: <strong>{settings.support_phone || '+91-4652-000000'}</strong>
          </p>
        </section>
      </div>
    </div>
  )
}
