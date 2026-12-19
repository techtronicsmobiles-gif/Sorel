import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { serviceAreas } from '../data/serviceAreas'
import { brandName } from '../brand'
export default function Contact() {
  const [pin, setPin] = useState(''),
    [result, setResult] = useState('')
  return (
    <div className="wrap page">
      <div className="page-head">
        <small>{brandName} · Support</small>
        <h1>Contact &amp; pickup support</h1>
        <p>
          Check service availability or find the details of your demo booking.
        </p>
      </div>
      <div className="two-up">
        <section className="panel">
          <MapPin className="green" />
          <h2>Check your PIN code</h2>
          <p>Demo pickup is available at selected addresses in Tamil Nadu.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const area = serviceAreas.find((a) => a.pincodes.includes(pin))
              setResult(
                area
                  ? 'Demo pickup is available in ' + area.city + '.'
                  : 'This PIN code is outside the demo pickup area.',
              )
            }}
          >
            <label>
              PIN code
              <input
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value)
                  setResult('')
                }}
              />
            </label>
            <button className="button">Check availability</button>
            <p role="status">{result}</p>
          </form>
        </section>
        <section className="panel">
          <h2>Booking help</h2>
          <p>
            Use your order number to review your pickup details, follow progress
            or cancel before collection.
          </p>
          <Link className="button secondary" to="/track">
            Track an order
          </Link>
          <hr />
          <h3>Support availability</h3>
          <p>
            This local preview offers self-service support. A live contact
            channel will be available when the service launches.
          </p>
        </section>
      </div>
    </div>
  )
}
