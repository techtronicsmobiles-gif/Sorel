import { useEffect, useMemo, useState } from 'react'
import { fetchServiceableLocations, useServiceAreas } from '../../services/locations'
import { localDay } from '../../services/demo'
import TurnstileWidget from '../../components/TurnstileWidget'

const TURNSTILE_ENABLED = Boolean((import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim())

export default function BookingForm({ contact, setContact, submit, submitting = false }) {
  const [error, setError] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileReset, setTurnstileReset] = useState(0)
  const [slotState, setSlotState] = useState({ key: '', slots: null })
  const { loaded, districts, cities, pincodes, slots: defaultSlots } = useServiceAreas()

  const selectedDistrict = useMemo(
    () => districts.find((d) => d.id === contact.districtId || d.name === contact.district) || null,
    [districts, contact.districtId, contact.district]
  )

  const districtCities = useMemo(
    () => (selectedDistrict ? cities.filter((c) => c.district_id === selectedDistrict.id) : []),
    [cities, selectedDistrict]
  )

  const selectedCity = useMemo(
    () => districtCities.find((c) => c.id === contact.cityId || c.name === contact.city) || null,
    [districtCities, contact.cityId, contact.city]
  )

  const cityPincodes = useMemo(
    () =>
      selectedCity
        ? pincodes.filter((p) => p.city_id === selectedCity.id)
        : selectedDistrict
          ? pincodes.filter((p) => p.district_id === selectedDistrict.id)
          : [],
    [pincodes, selectedCity, selectedDistrict]
  )

  const slotKey = contact.date ? `${contact.date}:${selectedCity?.id || 'global'}` : ''
  const slotLoading = Boolean(slotKey && slotState.key !== slotKey)
  const availableSlots = slotKey && slotState.key === slotKey && slotState.slots ? slotState.slots : defaultSlots

  // Fetch live slot capacity whenever pickup date or city changes
  useEffect(() => {
    if (!slotKey) return
    let active = true
    fetchServiceableLocations({ date: contact.date, cityId: selectedCity?.id })
      .then((res) => {
        if (active) setSlotState({ key: slotKey, slots: res?.slots || defaultSlots })
      })
      .catch(() => {
        if (active) setSlotState({ key: slotKey, slots: defaultSlots })
      })
    return () => {
      active = false
    }
  }, [slotKey, contact.date, selectedCity?.id, defaultSlots])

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

  async function onSubmit(e) {
    e.preventDefault()
    setError('')

    if (!selectedDistrict || !selectedCity) {
      setError('Choose a serviceable district and city.')
      return
    }
    const matchingPin = cityPincodes.find((p) => p.code === String(contact.pin || '').trim())
    if (!matchingPin) {
      setError(`PIN code ${contact.pin || ''} is not serviceable in ${selectedCity.name}.`)
      return
    }
    if (!contact.date || contact.date < localDay()) {
      setError('Choose today or a future pickup date.')
      return
    }
    const chosenSlot = availableSlots.find((s) => s.id === contact.pickupSlotId || s.label === contact.time)
    if (!chosenSlot) {
      setError('Choose an available pickup time slot.')
      return
    }
    if (chosenSlot.is_available === false) {
      setError(`The "${chosenSlot.label}" slot is full on ${contact.date}. Please select another slot or date.`)
      return
    }
    if (TURNSTILE_ENABLED && !turnstileToken) {
      setError('Please complete the security verification check before confirming your booking.')
      return
    }

    try {
      await submit({
        ...contact,
        state: 'Tamil Nadu',
        districtId: selectedDistrict.id,
        district: selectedDistrict.name,
        cityId: selectedCity.id,
        city: selectedCity.name,
        pincodeId: matchingPin.id,
        pin: matchingPin.code,
        pickupSlotId: chosenSlot.id,
        time: chosenSlot.label,
        ...(turnstileToken ? { turnstileToken } : {}),
      })
    } catch (err) {
      if (TURNSTILE_ENABLED) {
        setTurnstileToken('')
        setTurnstileReset((n) => n + 1)
      }
      setError(err?.message || 'Unable to confirm booking right now. Please try again.')
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="card-head">
        <h2>Pickup details</h2>
        <p>
          Enter your doorstep pickup address in Tamil Nadu. Our team will inspect the
          device on-site before issuing your final purchase offer.
        </p>
      </div>
      {!loaded && (
        <p className="notice" role="status">
          Loading serviceable locations and pickup slots...
        </p>
      )}
      <div className="form-grid">
        <label>
          Full name
          <input
            required
            autoComplete="name"
            maxLength={120}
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
            maxLength={10}
            title="Enter a 10-digit Indian mobile number"
            value={contact.mobile || ''}
            onChange={(e) => {
              setError('')
              setContact({ ...contact, mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })
            }}
          />
        </label>
        <label>
          Email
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
            value={selectedDistrict?.id || ''}
            onChange={(e) => {
              setError('')
              const d = districts.find((x) => x.id === e.target.value)
              setContact({
                ...contact,
                districtId: d?.id || '',
                district: d?.name || '',
                cityId: '',
                city: '',
                pin: '',
              })
            }}
          >
            <option value="">Select district</option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </label>
        <label>
          City / Town
          <select
            required
            name="city"
            disabled={!selectedDistrict}
            value={selectedCity?.id || ''}
            onChange={(e) => {
              setError('')
              const c = districtCities.find((x) => x.id === e.target.value)
              setContact({
                ...contact,
                cityId: c?.id || '',
                city: c?.name || '',
                pin: '',
              })
            }}
          >
            <option value="">Select city</option>
            {districtCities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label>
          PIN code
          <input
            required
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            list="sorel-serviceable-pins"
            value={contact.pin || ''}
            onChange={(e) => {
              setError('')
              setContact({ ...contact, pin: e.target.value.replace(/\D/g, '').slice(0, 6) })
            }}
          />
          <datalist id="sorel-serviceable-pins">
            {cityPincodes.map((p) => (
              <option key={p.id} value={p.code}>{p.area_name}</option>
            ))}
          </datalist>
          {cityPincodes.length > 0 && (
            <small>Serviceable PINs · {cityPincodes.map((p) => p.code).join(', ')}</small>
          )}
        </label>
        <label>
          Landmark (optional)
          <input maxLength={160} {...field('landmark')} />
        </label>
        <label className="full">
          Complete address
          <textarea
            required
            autoComplete="street-address"
            minLength={5}
            maxLength={240}
            rows="2"
            {...field('address')}
          />
        </label>
        <label>
          Preferred pickup date
          <input
            type="date"
            min={localDay()}
            required
            value={contact.date || ''}
            onChange={(e) => {
              setError('')
              setContact({ ...contact, date: e.target.value, pickupSlotId: '', time: '' })
            }}
          />
        </label>
        <label>
          Preferred time slot
          <select
            required
            disabled={slotLoading || !contact.date}
            value={contact.pickupSlotId || ''}
            onChange={(e) => {
              setError('')
              const s = availableSlots.find((x) => x.id === e.target.value)
              setContact({
                ...contact,
                pickupSlotId: s?.id || '',
                time: s?.label || '',
              })
            }}
          >
            <option value="">
              {!contact.date
                ? 'Choose a date first'
                : slotLoading
                  ? 'Checking slot availability...'
                  : 'Select available slot'}
            </option>
            {availableSlots.map((slot) => (
              <option
                key={slot.id}
                value={slot.id}
                disabled={slot.is_available === false}
              >
                {slot.label}
                {slot.is_available === false
                  ? ' (Fully booked)'
                  : typeof slot.remaining === 'number'
                    ? ` (${slot.remaining} left)`
                    : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      <TurnstileWidget
        onToken={(tok) => {
          setTurnstileToken(tok)
          if (tok) setError('')
        }}
        resetSignal={turnstileReset}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="button" type="submit" disabled={submitting || !loaded}>
        {submitting ? 'Confirming booking...' : 'Confirm pickup booking'}
      </button>
    </form>
  )
}
