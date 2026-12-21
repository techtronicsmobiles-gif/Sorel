import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, ArrowRight } from 'lucide-react'
import {
  useAdminQuery,
  StatusBadge,
  SimpleBarChart,
  TrendColumnChart,
  EmptyView,
  ErrorView,
} from '../components/AdminUI'
import { formatINR } from '../../lib/pricing'

export default function DashboardView() {
  const [range, setRange] = useState('')
  const [districtId, setDistrictId] = useState('')
  const { data: meta } = useAdminQuery('/api/admin/meta')

  const qs = new URLSearchParams()
  if (range) qs.set('range', range)
  if (districtId) qs.set('districtId', districtId)

  const { data, loading, error, reload } = useAdminQuery(`/api/admin/dashboard?${qs}`)
  const kpis = data?.kpis || {}
  const charts = data?.charts || {}
  const alerts = data?.alerts || []
  const recent = data?.recentBookings || []

  return (
    <>
      <div className="sa-page-head">
        <div>
          <h1>Dashboard</h1>
          <p>Live operational, catalogue, and financial metrics from Supabase PostgreSQL.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="sa-select" style={{ width: 'auto' }} value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="">All Time</option>
            <option value="today">Today</option>
            <option value="week">Last 7 Days</option>
            <option value="month">This Month</option>
          </select>
          <select className="sa-select" style={{ width: 'auto' }} value={districtId} onChange={(e) => setDistrictId(e.target.value)}>
            <option value="">All Districts</option>
            {(meta?.districts || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <button type="button" className="sa-btn sa-btn-secondary" onClick={reload}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {error && <ErrorView message={error} onRetry={reload} />}

      {alerts.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {alerts.map((a, i) => (
            <div key={i} className={`sa-alert ${a.level}`}>
              <span>{a.title}</span>
              <Link to={a.to} className="sa-btn sa-btn-secondary sa-btn-sm">
                View <ArrowRight size={12} />
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className="sa-kpi-grid">
        {[
          ['Total Bookings', loading ? '—' : kpis.totalBookings ?? 0],
          ["Today's Bookings", loading ? '—' : kpis.todaysBookings ?? 0],
          ['Pending Bookings', loading ? '—' : kpis.pendingBookings ?? 0],
          ['Confirmed Bookings', loading ? '—' : kpis.confirmedBookings ?? 0],
          ['Scheduled Pickups', loading ? '—' : kpis.scheduledPickups ?? 0],
          ['Completed Pickups', loading ? '—' : kpis.completedPickups ?? 0],
          ['Pending Inspections', loading ? '—' : kpis.pendingInspections ?? 0],
          ['Completed Orders', loading ? '—' : kpis.completedOrders ?? 0],
          ['Cancelled / Rejected', loading ? '—' : kpis.cancelledOrders ?? 0],
          ['Pending Payouts', loading ? '—' : kpis.pendingPayouts ?? 0],
          ['Completed Payouts', loading ? '—' : kpis.completedPayouts ?? 0],
          ['Acquisition Expenditure', loading ? '—' : formatINR(kpis.totalExpenditure || 0)],
          ['Active Pincodes', loading ? '—' : kpis.activePincodes ?? 0],
          ['Active Brands', loading ? '—' : kpis.activeBrands ?? 0],
          ['Active Models', loading ? '—' : kpis.activeModels ?? 0],
          ['Active Variants', loading ? '—' : kpis.activeVariants ?? 0],
        ].map(([label, value]) => (
          <div className="sa-kpi" key={label}>
            <span className="sa-kpi-label">{label}</span>
            <span className="sa-kpi-value">{value}</span>
          </div>
        ))}
      </div>

      <div className="sa-grid-2">
        <div className="sa-card">
          <div className="sa-card-head">
            <h2>Daily Booking Trends</h2>
          </div>
          <TrendColumnChart items={charts.dailyTrends} emptyLabel="No bookings recorded in this period yet." />
        </div>
        <div className="sa-card">
          <div className="sa-card-head">
            <h2>Booking Status Distribution</h2>
          </div>
          <SimpleBarChart items={charts.statusDistribution} emptyLabel="No order statuses recorded yet." />
        </div>
        <div className="sa-card">
          <div className="sa-card-head">
            <h2>District-wise Bookings</h2>
          </div>
          <SimpleBarChart items={charts.districtBreakdown} emptyLabel="No district bookings recorded yet." />
        </div>
        <div className="sa-card">
          <div className="sa-card-head">
            <h2>Most Booked Brands</h2>
          </div>
          <SimpleBarChart items={charts.topBrands} emptyLabel="No brand bookings recorded yet." />
        </div>
      </div>

      <div className="sa-card">
        <div className="sa-card-head">
          <h2>Recent Bookings</h2>
          <Link to="/admin/orders" className="sa-btn sa-btn-secondary sa-btn-sm">
            All Bookings <ArrowRight size={13} />
          </Link>
        </div>
        {recent.length === 0 ? (
          <EmptyView
            title="No customer bookings yet"
            description="Every booking submitted through the SOREĽ website automatically appears here in real time."
          />
        ) : (
          <div className="sa-table-wrap">
            <table className="sa-table">
              <thead>
                <tr>
                  <th>Booking Ref</th>
                  <th>Customer</th>
                  <th>Device</th>
                  <th>Location</th>
                  <th>Estimated</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {recent.map((o) => (
                  <tr key={o.id}>
                    <td><strong>{o.order_reference}</strong></td>
                    <td>{o.customer_name}</td>
                    <td>{o.brand_name_snapshot} {o.model_name_snapshot}</td>
                    <td>{o.city_name_snapshot}, {o.district_name_snapshot}</td>
                    <td>{formatINR(o.estimated_price)}</td>
                    <td><StatusBadge status={o.status} /></td>
                    <td>
                      <Link to={`/admin/orders/${o.id}`} className="sa-btn sa-btn-secondary sa-btn-sm">
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}
