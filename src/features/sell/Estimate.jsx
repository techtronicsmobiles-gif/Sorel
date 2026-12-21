import { Link } from "react-router-dom";
import { AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { DeviceImage } from "../../components/UI";
import { money } from "../../services/valuation";

export default function Estimate({
  model,
  name,
  serverQuote,
  loading,
  error,
  onRetry,
  next,
}) {
  const amount = serverQuote?.quotation?.final_amount;
  const basePrice = serverQuote?.breakdown?.base_price;
  const deductions = serverQuote?.breakdown?.items || [];

  return (
    <section className="ev-panel ev-final">
      <DeviceImage model={model} />
      <h1>{name}</h1>
      <p>Server-Verified Estimated Value</p>

      {loading ? (
        <p style={{ margin: "12px 0", color: "var(--muted)" }}>
          Calculating your verified quote...
        </p>
      ) : error ? (
        <div className="notice" role="alert" style={{ margin: "12px auto", maxWidth: 420 }}>
          <AlertCircle size={18} />
          <div>
            <p style={{ margin: 0 }}>{error}</p>
            {onRetry && (
              <button
                type="button"
                className="button secondary"
                style={{ marginTop: 8 }}
                onClick={onRetry}
              >
                <RefreshCw size={14} /> Retry quote
              </button>
            )}
          </div>
        </div>
      ) : amount != null ? (
        <>
          <strong className="ev-price">{money(amount)}</strong>
          {basePrice != null && (
            <div style={{ maxWidth: 420, margin: "8px auto 14px", fontSize: 13.5, textAlign: "left" }}>
              <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
                <span>Base variant value</span>
                <strong>{money(basePrice)}</strong>
              </div>
              {deductions.map((item, idx) => (
                <div
                  key={`${item.label}-${idx}`}
                  style={{ display: "flex", justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid var(--line)", color: "var(--muted)" }}
                >
                  <span>{item.label}</span>
                  <span>{item.adjustment_amount < 0 ? `-${money(Math.abs(item.adjustment_amount))}` : `+${money(item.adjustment_amount)}`}</span>
                </div>
              ))}
            </div>
          )}
          <div className="notice" style={{ maxWidth: 460, margin: "12px auto 18px", textAlign: "left" }}>
            <ShieldCheck size={18} />
            <span>
              This online estimate is subject to physical inspection at pickup. You
              will receive a final purchase offer to accept or reject before sale.
            </span>
          </div>
          <Link className="ev-button" to={next}>
            Book pickup →
          </Link>
        </>
      ) : null}
    </section>
  );
}
