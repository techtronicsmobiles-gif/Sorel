import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import {
  BrandCard,
  DeviceImage,
  EmptyState,
  SearchBox,
} from "../components/UI";
import {
  getBrand,
  getBrands,
  getModel,
  getModelsByBrand,
  getVariants,
  searchModels,
} from "../services/catalogue";
import { calculateEstimate, money } from "../services/valuation";
import {
  basicQuestions,
  defects,
  details,
  functions,
  accessories,
} from "../data/assessmentQuestions";
import {
  createBooking,
  read,
  save,
  session,
  setSession,
} from "../services/demo";
import Assessment, { DemoLogin } from "../features/sell/Assessment";
import BookingForm from "../features/sell/BookingForm";
import Estimate from "../features/sell/Estimate";
import "../features/sell/evaluation.css";
function seriesOf(model) {
  const name = model.name.replace(
    /^(Samsung |Galaxy |Lenovo |Moto |Motorola |vivo |OPPO |realme |Redmi |POCO |OnePlus |Xiaomi )/i,
    "",
  );
  const match = name.match(/^(?:Galaxy )?([A-Za-z]+)(?=\d|\s|$)/);
  return (match?.[1] || model.name.split(" ")[0]) + " Series";
}
function Catalogue({ brand }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const models = brand ? getModelsByBrand(brand.id) : [];
  const series = [...new Set(models.map(seriesOf))];
  const found = brand
    ? models.filter(
        (m) =>
          m.name.toLowerCase().includes(query.trim().toLowerCase()) &&
          (filter === "All" || seriesOf(m) === filter),
      )
    : getBrands().filter((b) =>
        b.name.toLowerCase().includes(query.trim().toLowerCase()),
      );
  const matches = !brand && query.trim() ? searchModels(query) : [];
  const modelCard = (m) => (
    <Link
      className="ev-model"
      key={m.id}
      to={"/sell/" + m.brandId + "/" + m.id}
    >
      <DeviceImage model={m} />
      <strong>{m.name}</strong>
    </Link>
  );
  return (
    <div className="wrap page ev-flow">
      <nav className="ev-breadcrumb" aria-label="Breadcrumb">
        <Link to="/">Home</Link>
        <span>›</span>
        <Link to="/sell">Sell Old Mobile Phone</Link>
        {brand && (
          <>
            <span>›</span>
            <span>Sell Old {brand.name}</span>
          </>
        )}
      </nav>
      <div className="ev-catalogue-head">
        <h1>
          {brand
            ? `Sell Old ${brand.name} Mobile Phone`
            : "Sell Old Mobile Phone"}
        </h1>
        <SearchBox
          label={brand ? "Select Model" : "Search brands or models"}
          value={query}
          onChange={setQuery}
        />
      </div>
      {brand && (
        <>
          <h2>Select Series</h2>
          <div className="ev-filters">
            {["All", ...series].map((s) => (
              <button
                key={s}
                aria-pressed={filter === s}
                onClick={() => setFilter(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <h2>Select Model</h2>
        </>
      )}
      <div className={brand ? "ev-model-grid" : "brand-grid"}>
        {found.map((item) =>
          brand ? modelCard(item) : <BrandCard key={item.id} brand={item} />,
        )}
      </div>
      {matches.length > 0 && (
        <div className="ev-model-grid">{matches.map(modelCard)}</div>
      )}
      {!found.length && !matches.length && (
        <EmptyState title="No matches">
          Try another search or filter.
        </EmptyState>
      )}
    </div>
  );
}
function DeviceJourney({ brand, model, step }) {
  const navigate = useNavigate();
  const key = "draft:" + model.id;
  const [draft, setDraft] = useState(() => {
    const mobile = session() || "";
    const old = read(key, {}, sessionStorage);
    return old.workflow === 2
      ? old
      : {
          workflow: 2,
          answers: {},
          completed: [],
          variantId: old.variantId,
          contact: { ...(mobile ? read("profile:" + mobile, {}) : {}), mobile },
        };
  });
  const [login, setLogin] = useState(false);
  const root = "/sell/" + brand.id + "/" + model.id;
  const variants = getVariants(model.id);
  const variant = variants.find((v) => v.id === draft.variantId);
  const answers = draft.answers;
  const steps = [
    "basic",
    "defects",
    ...(answers.display === "Yes" ? ["screen"] : []),
    "functions",
    "accessories",
  ];
  const index = steps.indexOf(step);
  const name =
    model.name +
    (variant
      ? " (" + [variant.ram, variant.storage].filter(Boolean).join("/") + ")"
      : "");
  const estimate = variant && calculateEstimate(model, variant, answers);
  function update(changes) {
    const next = { ...draft, ...changes };
    save(key, next, sessionStorage);
    setDraft(next);
  }
  function change(id, value) {
    const next = { ...answers, [id]: value };
    if (id === "display" && value === "No")
      details.forEach((q) => delete next[q.id]);
    update({
      answers: next,
      bookingId: null,
      completed: draft.completed.filter((s) => steps.indexOf(s) < index),
    });
  }
  const validStep = (s) =>
    s === "basic"
      ? basicQuestions.every((q) => q.choices.includes(answers[q.id]))
      : s === "screen"
        ? details.every((q) => q.choices.includes(answers[q.id]))
        : draft.completed.includes(s);
  const missing = steps.find((s) => !validStep(s));
  if (step && !variant) return <Navigate replace to={root} />;
  if (step && ![...steps, "estimate", "pickup"].includes(step))
    return <Navigate replace to={root + "/basic"} />;
  if (
    missing &&
    (["estimate", "pickup"].includes(step) || index > steps.indexOf(missing))
  )
    return <Navigate replace to={root + "/" + missing} />;
  if (["estimate", "pickup"].includes(step) && !session())
    return <Navigate replace to={root + "/accessories"} />;
  function next() {
    const nextAnswers = { ...answers };
    const items =
      step === "defects"
        ? defects
        : step === "functions"
          ? functions
          : step === "accessories"
            ? accessories
            : [];
    items.forEach(([id]) => {
      nextAnswers[id] ??= "No";
    });
    update({
      answers: nextAnswers,
      completed: [...new Set([...draft.completed, step])],
    });
    if (step === "accessories" && !session()) setLogin(true);
    else navigate(root + "/" + (steps[index + 1] || "estimate"));
  }
  function book(contact) {
    const id = draft.bookingId || "SR-" + crypto.randomUUID().toUpperCase();
    update({ bookingId: id });
    const order = createBooking(id, {
      modelId: model.id,
      modelName: model.name,
      variant: [variant.ram, variant.storage].filter(Boolean).join(" · "),
      estimate,
      contact,
    });
    save("access:" + order.id, true, sessionStorage);
    navigate("/booking/" + order.id, { replace: true });
  }
  const back = !step
    ? "/sell/" + brand.id
    : step === "pickup"
      ? root + "/estimate"
      : step === "estimate"
        ? root + "/accessories"
        : index > 0
          ? root + "/" + steps[index - 1]
          : root;
  const summary = [
    [
      "Device Details",
      basicQuestions
        .filter((q) => answers[q.id])
        .map((q) => `${q.label} ${answers[q.id]}`),
    ],
    [
      "Screen Condition",
      [
        ...defects
          .filter(([id]) => answers[id] === "Yes")
          .map(([, label]) => label),
        ...(answers.display === "Yes"
          ? details.filter((q) => answers[q.id]).map((q) => answers[q.id])
          : []),
      ],
    ],
    [
      "Functional Condition",
      functions
        .filter(([id]) => answers[id] === "Yes")
        .map(([, label]) => label),
    ],
    [
      "Accessories",
      accessories
        .filter(([id]) => answers[id] === "Yes")
        .map(([, label]) => label),
    ],
  ];
  return (
    <div className="wrap page ev-flow">
      <Link className="back" to={back}>
        <ChevronLeft />
        Back
      </Link>
      {!step && (
        <section className="ev-panel ev-estimate">
          <DeviceImage model={model} />
          <div>
            <h1>{name}</h1>
            <fieldset className="ev-question">
              <legend>Select Variant</legend>
              <div className="ev-radio-row">
                {variants.map((v) => (
                  <label
                    key={v.id}
                    className={variant?.id === v.id ? "selected" : ""}
                  >
                    <input
                      type="radio"
                      name="variant"
                      checked={variant?.id === v.id}
                      onChange={() =>
                        update({ variantId: v.id, bookingId: null })
                      }
                    />
                    {[v.ram, v.storage].filter(Boolean).join("/")}
                  </label>
                ))}
              </div>
            </fieldset>
            <p>Get Upto</p>
            <strong className="ev-price">
              {money(
                variant
                  ? estimate.base
                  : Math.max(
                      ...variants.map(
                        (v) => calculateEstimate(model, v, {}).base,
                      ),
                    ),
              )}
            </strong>
            <p>100+ already sold</p>
            <button
              className="ev-button"
              disabled={!variant}
              onClick={() => navigate(root + "/basic")}
            >
              Get Exact Value →
            </button>
          </div>
        </section>
      )}
      {index >= 0 && (
        <div className="ev-layout">
          <section className="ev-panel">
            <Assessment
              {...{ step, answers }}
              onChange={change}
              onNext={next}
            />
          </section>
          <aside className="ev-panel ev-summary">
            <div className="ev-summary-device">
              <DeviceImage model={model} />
              <h2>{name}</h2>
            </div>
            <h2>Device Evaluation</h2>
            {summary.map(([title, values]) => (
              <section key={title}>
                <h3>{title}</h3>
                <ul>
                  {values.map((v) => (
                    <li key={v}>{v}</li>
                  ))}
                </ul>
                {values.length === 0 && (
                  <p>
                    {draft.completed.includes(
                      title === "Screen Condition"
                        ? "defects"
                        : title === "Functional Condition"
                          ? "functions"
                          : title === "Accessories"
                            ? "accessories"
                            : "basic",
                    )
                      ? "None selected"
                      : "Not selected yet"}
                  </p>
                )}
              </section>
            ))}
          </aside>
        </div>
      )}
      {step === "estimate" && (
        <Estimate
          model={model}
          name={name}
          estimate={estimate}
          next={root + "/pickup"}
        />
      )}
      {step === "pickup" && (
        <section className="ev-panel">
          <BookingForm
            contact={draft.contact}
            setContact={(contact) => update({ contact, bookingId: null })}
            submit={book}
          />
        </section>
      )}
      {login && (
        <DemoLogin
          model={model}
          name={name}
          onClose={() => setLogin(false)}
          onLogin={(mobile) => {
            setSession(mobile);
            update({ contact: { ...draft.contact, mobile } });
            setLogin(false);
            navigate(root + "/estimate");
          }}
        />
      )}
    </div>
  );
}
export default function Sell() {
  const { brandId, modelId, step } = useParams();
  const brand = getBrand(brandId),
    model = getModel(modelId);
  if ((brandId && !brand) || (modelId && model?.brandId !== brandId))
    return (
      <EmptyState
        title="Device unavailable"
        action={<Link to="/sell">Browse brands</Link>}
      >
        Select a supported phone to continue.
      </EmptyState>
    );
  return model ? (
    <DeviceJourney key={model.id} {...{ brand, model, step }} />
  ) : (
    <Catalogue key={brandId || "brands"} brand={brand} />
  );
}
