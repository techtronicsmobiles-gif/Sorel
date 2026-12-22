import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import {
  BrandCard,
  DeviceImage,
  EmptyState,
  SearchBox,
} from "../components/UI";
import {
  getVariants,
  searchModels,
  useCatalogue,
} from "../services/catalogue";
import { calculateEstimate, money, requestServerQuotation } from "../services/valuation";
import {
  basicQuestions,
  defects,
  details,
  functions,
  accessories,
} from "../data/assessmentQuestions";
import { read, save } from "../services/demo";
import { useAuth } from "../services/auth";
import { apiRequest } from "../services/api";
import Assessment, { CustomerAuthModal } from "../features/sell/Assessment";
import BookingForm from "../features/sell/BookingForm";
import Estimate from "../features/sell/Estimate";
import "../features/sell/evaluation.css";

function seriesOf(model) {
  if (model.series) return model.series;
  const name = model.name.replace(
    /^(Samsung |Galaxy |Lenovo |Moto |Motorola |vivo |OPPO |realme |Redmi |POCO |OnePlus |Xiaomi )/i,
    "",
  );
  const match = name.match(/^(?:Galaxy )?([A-Za-z]+)(?=\d|\s|$)/);
  return (match?.[1] || model.name.split(" ")[0]) + " Series";
}

function Catalogue({ brand, brands, models }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const brandModels = brand ? models.filter((m) => m.brandId === brand.id) : [];
  const series = [...new Set(brandModels.map(seriesOf))];
  const found = brand
    ? brandModels.filter(
        (m) =>
          m.name.toLowerCase().includes(query.trim().toLowerCase()) &&
          (filter === "All" || seriesOf(m) === filter),
      )
    : brands.filter((b) =>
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

function DeviceJourney({ brand, model, step, customQuestions = [] }) {
  const navigate = useNavigate();
  const auth = useAuth();
  const key = "draft:" + model.id;

  const [draft, setDraft] = useState(() => {
    const old = read(key, {}, sessionStorage);
    return old.workflow === 3
      ? old
      : {
          workflow: 3,
          answers: {},
          completed: [],
          variantId: old.variantId,
          quotation: null,
          idempotencyKey: null,
          contact: {},
        };
  });
  const [showAuth, setShowAuth] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const [submitting, setSubmitting] = useState(false);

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
    ...(customQuestions.length > 0 ? ["extra"] : []),
  ];
  const lastAssessmentStep = steps[steps.length - 1];
  const index = steps.indexOf(step);
  const name =
    model.name +
    (variant
      ? " (" + [variant.ram, variant.storage].filter(Boolean).join("/") + ")"
      : "");

  const update = useCallback(
    (changes) => {
      setDraft((prev) => {
        const next = { ...prev, ...changes };
        save(key, next, sessionStorage);
        return next;
      });
    },
    [key],
  );

  // Merge authenticated profile defaults into contact without setState-in-effect
  const effectiveContact = {
    name: draft.contact?.name || auth.profile?.full_name || "",
    email: draft.contact?.email || auth.user?.email || "",
    mobile: draft.contact?.mobile || auth.profile?.phone || "",
    ...draft.contact,
  };

  const modelUuid = model?.uuid || "";
  const variantUuid = variant?.uuid || "";
  const quotationId = draft.quotation?.quotation?.id || "";

  // Fetch authoritative server-side quotation on demand (retry button or booking fallback)
  async function fetchQuote() {
    if (!modelUuid || !variantUuid) {
      setQuoteError("Live catalogue pricing is still loading. Please retry.");
      return null;
    }
    setQuoteLoading(true);
    setQuoteError("");
    try {
      const res = await requestServerQuotation({
        modelUuid,
        variantUuid,
        answers,
      });
      update({
        quotation: res,
        idempotencyKey: `booking:${crypto.randomUUID()}`,
      });
      return res;
    } catch (err) {
      setQuoteError(err?.message || "Unable to compute verified price estimate.");
      return null;
    } finally {
      setQuoteLoading(false);
    }
  }

  useEffect(() => {
    if (
      (step !== "estimate" && step !== "pickup") ||
      !auth.user ||
      !modelUuid ||
      !variantUuid ||
      quotationId
    ) {
      return;
    }
    let active = true;
    requestServerQuotation({ modelUuid, variantUuid, answers })
      .then((res) => {
        if (!active) return;
        setQuoteError("");
        update({
          quotation: res,
          idempotencyKey: `booking:${crypto.randomUUID()}`,
        });
      })
      .catch((err) => {
        if (active) setQuoteError(err?.message || "Unable to compute verified price estimate.");
      })
      .finally(() => {
        if (active) setQuoteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [step, auth.user, modelUuid, variantUuid, quotationId, answers, update]);

  function change(id, value) {
    const next = { ...answers, [id]: value };
    if (id === "display" && value === "No")
      details.forEach((q) => delete next[q.id]);
    update({
      answers: next,
      quotation: null,
      idempotencyKey: null,
      completed: draft.completed.filter((s) => steps.indexOf(s) < index),
    });
  }

  const validStep = (s) =>
    s === "basic"
      ? basicQuestions.every((q) => q.choices.includes(answers[q.id]))
      : s === "screen"
        ? details.every((q) => q.choices.includes(answers[q.id]))
        : s === "extra"
          ? customQuestions.every(
              (q) =>
                q.is_required === false ||
                (q.assessment_options || []).some((o) => o.code === answers[q.code]),
            )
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
  if (["estimate", "pickup"].includes(step) && !auth.loading && !auth.user)
    return <Navigate replace to={root + "/" + lastAssessmentStep} />;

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
      quotation: null,
      completed: [...new Set([...draft.completed, step])],
    });
    if (step === lastAssessmentStep && !auth.user) setShowAuth(true);
    else navigate(root + "/" + (steps[index + 1] || "estimate"));
  }

  async function book(contact) {
    if (submitting) return;
    setSubmitting(true);
    try {
      let activeQuote = draft.quotation;
      if (!activeQuote?.quotation?.id) {
        activeQuote = await fetchQuote();
      }
      if (!activeQuote?.quotation?.id) {
        throw new Error("Could not verify server quotation. Please retry from the estimate step.");
      }

      const idempKey = draft.idempotencyKey || `booking:${crypto.randomUUID()}`;
      update({ idempotencyKey: idempKey, contact });

      const result = await apiRequest("/api/bookings", {
        method: "POST",
        headers: {
          "X-Idempotency-Key": idempKey,
          ...(contact.turnstileToken ? { "X-Turnstile-Token": contact.turnstileToken } : {}),
        },
        body: {
          quotationId: activeQuote.quotation.id,
          customerName: contact.name,
          customerPhone: contact.mobile,
          customerEmail: contact.email || auth.user?.email || "",
          addressLine1: contact.address,
          landmark: contact.landmark || "",
          districtId: contact.districtId,
          cityId: contact.cityId,
          pincode: contact.pin,
          pickupDate: contact.date,
          pickupSlotId: contact.pickupSlotId,
          idempotencyKey: idempKey,
          ...(contact.turnstileToken ? { turnstileToken: contact.turnstileToken } : {}),
        },
      });

      if (!result?.order?.id) {
        throw new Error("Booking was not saved by the server. Please try again.");
      }

      // Clear draft only after server confirms database persistence
      sessionStorage.removeItem("resale-draft-v2:" + key);
      navigate("/booking/" + result.order.id, { replace: true });
    } finally {
      setSubmitting(false);
    }
  }

  const back = !step
    ? "/sell/" + brand.id
    : step === "pickup"
      ? root + "/estimate"
      : step === "estimate"
        ? root + "/" + lastAssessmentStep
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
    ...(customQuestions.length > 0
      ? [
          [
            "Additional Checks",
            customQuestions
              .filter((q) => answers[q.code])
              .map((q) => {
                const opt = (q.assessment_options || []).find((o) => o.code === answers[q.code]);
                return `${q.question_text}: ${opt?.label || answers[q.code]}`;
              }),
          ],
        ]
      : []),
  ];

  const maxVariantPrice =
    variants.length > 0
      ? Math.max(...variants.map((v) => v.basePrice ?? calculateEstimate(model, v, {}).base))
      : 0;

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
                        update({ variantId: v.id, quotation: null, idempotencyKey: null })
                      }
                    />
                    {[v.ram, v.storage].filter(Boolean).join("/")}
                  </label>
                ))}
              </div>
            </fieldset>
            <p>Get Upto</p>
            <strong className="ev-price">
              {money(variant ? (variant.basePrice ?? calculateEstimate(model, variant, {}).base) : maxVariantPrice)}
            </strong>
            <p>Doorstep inspection · Instant offer approval</p>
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
              {...{ step, answers, customQuestions }}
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
          serverQuote={draft.quotation}
          loading={quoteLoading || auth.loading || (!quotationId && !quoteError)}
          error={quoteError}
          onRetry={fetchQuote}
          next={root + "/pickup"}
        />
      )}
      {step === "pickup" && (
        <section className="ev-panel">
          <BookingForm
            contact={effectiveContact}
            setContact={(contact) => update({ contact })}
            submit={book}
            submitting={submitting}
          />
        </section>
      )}
      {showAuth && (
        <CustomerAuthModal
          model={model}
          name={name}
          onClose={() => setShowAuth(false)}
          onLogin={(info) => {
            if (info) {
              update({
                contact: {
                  ...draft.contact,
                  ...(info.name ? { name: info.name } : {}),
                  ...(info.email ? { email: info.email } : {}),
                  ...(info.mobile ? { mobile: info.mobile } : {}),
                },
              });
            }
            setShowAuth(false);
            navigate(root + "/estimate");
          }}
        />
      )}
    </div>
  );
}

export default function Sell() {
  const { brandId, modelId, step } = useParams();
  const { brands, models, customQuestions } = useCatalogue();
  const brand = brands.find((b) => b.id === brandId);
  const model = models.find((m) => m.id === modelId);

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
    <DeviceJourney key={model.id} {...{ brand, model, step, customQuestions }} />
  ) : (
    <Catalogue key={brandId || "brands"} brand={brand} brands={brands} models={models} />
  );
}
