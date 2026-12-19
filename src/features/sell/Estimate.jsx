import { Link } from "react-router-dom";
import { DeviceImage } from "../../components/UI";
import { money } from "../../services/valuation";

export default function Estimate({ model, name, estimate, next }) {
  return (
    <section className="ev-panel ev-final">
      <DeviceImage model={model} />
      <h1>{name}</h1>
      <p>Final Exact Value</p>
      <strong className="ev-price">{money(estimate.total)}</strong>
      <Link className="ev-button" to={next}>
        Book pickup →
      </Link>
    </section>
  );
}
