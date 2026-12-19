import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { BadgeCheck, Check, PackageSearch, Truck } from 'lucide-react'
import { motion } from 'framer-motion'
import { DeviceImage, EmptyState } from '../components/UI'
import { getModel } from '../services/catalogue'
import { getOrder, read, session, stages, updateOrder } from '../services/demo'
import { money } from '../services/valuation'
import { brandName } from '../brand'

export function OrderTimeline({ stage }) {
  if (stage < 0)
    return (
      <div className="notice">
        {stage === -1 ? 'Booking cancelled' : 'Offer rejected'} · This demo
        request is closed.
      </div>
    )
  return (
    <ol className="timeline">
      {stages.map((label, i) => (
        <li
          key={label}
          className={i <= stage ? 'done' : ''}
          aria-current={i === stage ? 'step' : undefined}
        >
          <span>{i < stage && <Check size={12} />}</span>
          <div>
            {label}
            {i === stage && <small>Current status</small>}
          </div>
        </li>
      ))}
    </ol>
  )
}
export default function Orders({ confirmation = false }) {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const lookup = params.get('order') || ''
  const order = getOrder(confirmation ? id : lookup)
  const [error, setError] = useState('')
  const [cancel, setCancel] = useState(false)
  const [, refresh] = useState(0)
  const allowed =
    order &&
    (session() === order.contact.mobile ||
      read('access:' + order.id, false, sessionStorage))
  if (confirmation && !allowed)
    return (
      <EmptyState
        title="Booking details unavailable"
        action={
          <Link className="button" to="/track">
            Track order
          </Link>
        }
      >
        Use your order number and demo account to view your booking.
      </EmptyState>
    )
  return (
    <div className="wrap page">
      <div className="page-head">
        <small>{brandName} · Orders</small>
        <h1>{confirmation ? 'Demo booking confirmed' : 'Track your order'}</h1>
        <p>
          {confirmation
            ? 'Your pickup details have been saved in this browser.'
            : 'Follow your device from booking through to payment.'}
        </p>
      </div>
      {!confirmation && (
        <form
          className="panel track-form"
          onSubmit={(e) => {
            e.preventDefault()
            const key = e.currentTarget.elements.number.value
              .trim()
              .toUpperCase()
            const result = getOrder(key)
            setParams({ order: key })
            setError(
              result &&
                (session() === result.contact.mobile ||
                  read('access:' + result.id, false, sessionStorage))
                ? ''
                : 'Sign in with the booking’s demo mobile number and check the order number.',
            )
          }}
        >
          <label>
            Order number
            <input
              key={lookup}
              name="number"
              defaultValue={lookup}
              required
              placeholder="SR-…"
              autoComplete="off"
            />
          </label>
          <button className="button">
            <PackageSearch size={18} />
            Find order
          </button>
          {!session() && <p className="full">
            Returning seller?{' '}
            <Link
              className="text-link"
              to={'/login?next=' + encodeURIComponent('/track?order=' + lookup)}
            >
              Sign in with demo OTP
            </Link>
          </p>}
        </form>
      )}
      {error && !allowed && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {allowed && (
        <div className="flow-grid">
          <motion.section
            className="panel"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            <div className="card-head">
              <div className="inline-label">
                <BadgeCheck size={20} />
                Demo booking
              </div>
              <h2>{confirmation ? 'Booking summary' : 'Order timeline'}</h2>
              <p className="order-id">{order.id}</p>
            </div>
            {confirmation ? (
              <>
                <div className="notice">
                  <Truck size={18} />
                  Preview only. No pickup has been scheduled.
                </div>
                <h3>Next steps</h3>
                <p>
                  Back up the device and gather the accessories you selected. In
                  a live booking, the pickup team will confirm the slot before
                  visiting.
                </p>
                <Link className="button" to={'/track?order=' + order.id}>
                  Track this order
                </Link>
              </>
            ) : (
              <>
                <OrderTimeline stage={order.stage} />
                {order.stage >= 0 &&
                  order.stage < 3 &&
                  (cancel ? (
                    <div className="notice">
                      <span>Cancel this demo pickup?</span>
                      <button
                        onClick={() => {
                          updateOrder(order.id, -1)
                          setCancel(false)
                          refresh((x) => x + 1)
                        }}
                      >
                        Yes, cancel
                      </button>
                      <button onClick={() => setCancel(false)}>
                        Keep booking
                      </button>
                    </div>
                  ) : (
                    <button
                      className="button secondary"
                      onClick={() => setCancel(true)}
                    >
                      Cancel pickup
                    </button>
                  ))}
              </>
            )}
          </motion.section>
          <aside className="panel device-summary">
            <div className="device-frame">
              <DeviceImage model={getModel(order.modelId)} />
            </div>
            <h2>{order.modelName}</h2>
            <p>{order.variant}</p>
            <hr />
            <small>Demo estimate</small>
            <h2>{money(order.estimate.total)}</h2>
            <h3>Pickup details</h3>
            <p>
              {order.contact.name}
              <br />
              {order.contact.address}, {order.contact.city} {order.contact.pin}
              <br />
              {order.contact.date} · {order.contact.time}
            </p>
          </aside>
        </div>
      )}
      {!confirmation && !allowed && !error && (
        <EmptyState title="Your timeline will appear here">
          Enter the order number from your demo confirmation.
        </EmptyState>
      )}
    </div>
  )
}
