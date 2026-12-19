import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getOrders, stages, updateOrder } from '../services/demo'
import { brandName } from '../brand'
import { EmptyState } from '../components/UI'
export default function Admin() {
  const [orders, setOrders] = useState(getOrders)
  const [message, setMessage] = useState('')
  return (
    <div className="wrap page">
      <div className="page-head">
        <small>{brandName} · Admin panel</small>
        <h1>Demo operations</h1>
        <p>
          Manage sample orders stored in this browser. Status changes update the
          demo tracking timeline.
        </p>
      </div>
      {orders.length ? (
        <div className="panel">
          <h2>Local bookings</h2>
          {orders.map((o) => (
            <div className="admin-row" key={o.id}>
              <div>
                <b>{o.modelName}</b>
                <p className="order-id">{o.id}</p>
              </div>
              <label>
                Demo status
                <select
                  value={o.stage}
                  onChange={(e) => {
                    updateOrder(o.id, Number(e.target.value))
                    setOrders(getOrders())
                    setMessage('Demo status updated.')
                  }}
                >
                  {stages.map((s, i) => (
                    <option value={i} key={s}>
                      {s}
                    </option>
                  ))}
                  <option value="-1">Cancelled</option>
                  <option value="-2">Rejected</option>
                </select>
              </label>
            </div>
          ))}
          <p role="status">{message}</p>
        </div>
      ) : (
        <EmptyState
          title="No demo orders"
          action={
            <Link className="button" to="/sell">
              Start a demo booking
            </Link>
          }
        >
          Local bookings will appear in this panel.
        </EmptyState>
      )}
    </div>
  )
}
