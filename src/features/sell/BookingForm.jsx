import { useState } from 'react'
import { serviceAreas } from '../../data/serviceAreas'
import { localDay } from '../../services/demo'
const slots = ['09:00–12:00', '12:00–15:00', '15:00–18:00']
export default function BookingForm({ contact, setContact, submit }) {
  const [error, setError] = useState('')
  const area = serviceAreas.find((a) => a.district === contact.district)
  function field(key) {
    return {
      name: key,
      value: contact[key] || '',
      onChange: (e) => {
        setError('')
        setContact({ ...contact, [key]: e.target.value })
      },
    }
  }
  function onSubmit(e) {
    e.preventDefault()
    if (!area?.pincodes.includes(contact.pin) || contact.city !== area.city)
      return setError('Choose a supported city and PIN code.')
    if (contact.date < localDay())
      return setError('Choose today or a future pickup date.')
    try {
      submit({ ...contact, state: 'Tamil Nadu' })
    } catch {
      setError(
        'The demo booking could not be saved. Check that browser storage is available and try again.',
      )
    }
  }
  return (
    <form onSubmit={onSubmit}>
      <div className="card-head">
        <h2>Pickup details</h2>
        <p>
          Use sample details. This demo stores your booking in this browser.
        </p>
      </div>
      <div className="form-grid">
        <label>
          Full name
          <input
            required
            autoComplete="name"
            maxLength={80}
            pattern=".*\S.*"
            {...field('name')}
          />
        </label>
        <label>
          Mobile number
          <input
            required
            autoComplete="tel-national"
            type="tel"
            inputMode="numeric"
            pattern="[6-9][0-9]{9}"
            title="Enter a 10-digit Indian mobile number"
            {...field('mobile')}
          />
        </label>
        <label>
          Email (optional)
          <input type="email" autoComplete="email" {...field('email')} />
        </label>
        <label>
          State
          <input value="Tamil Nadu" readOnly />
        </label>
        <label>
          District
          <select
            required
            name="district"
            value={contact.district || ''}
            onChange={(e) =>
              setContact({
                ...contact,
                district: e.target.value,
                city: '',
                pin: '',
              })
            }
          >
            <option value="">Select district</option>
            {serviceAreas.map((a) => (
              <option key={a.district}>{a.district}</option>
            ))}
          </select>
        </label>
        <label>
          City
          <select required {...field('city')}>
            <option value="">Select city</option>
            {area && <option>{area.city}</option>}
          </select>
        </label>
        <label>
          PIN code
          <input
            required
            inputMode="numeric"
            pattern="[0-9]{6}"
            {...field('pin')}
          />
          {area && <small>Demo coverage · {area.pincodes.join(', ')}</small>}
        </label>
        <label>
          Landmark (optional)
          <input {...field('landmark')} />
        </label>
        <label className="full">
          Complete address
          <textarea
            required
            autoComplete="street-address"
            rows="2"
            {...field('address')}
          />
        </label>
        <label>
          Preferred pickup date
          <input type="date" min={localDay()} required {...field('date')} />
        </label>
        <label>
          Preferred time
          <select required {...field('time')}>
            <option value="">Select time</option>
            {slots.map((slot) => (
              <option key={slot}>{slot}</option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="button">Save demo booking</button>
    </form>
  )
}
