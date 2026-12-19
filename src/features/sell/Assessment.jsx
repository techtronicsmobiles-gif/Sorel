import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Volume2,
  Fingerprint,
  Wifi,
  Battery,
  Power,
  Plug,
  ScanFace,
  BellOff,
  Bluetooth,
  Vibrate,
  Mic,
  Scan,
  Package,
  LockKeyhole,
  KeyRound,
  Users,
  X,
  Sparkles,
} from "lucide-react";
import { DeviceImage } from "../../components/UI";
import {
  basicQuestions,
  defects,
  details,
  functions,
  accessories,
} from "../../data/assessmentQuestions";
const symbols = {
  front: Camera,
  rear: Camera,
  volume: Volume2,
  fingerprint: Fingerprint,
  wifi: Wifi,
  battery: Battery,
  speaker: Volume2,
  power: Power,
  port: Plug,
  face: ScanFace,
  silent: BellOff,
  receiver: Volume2,
  cameraGlass: Camera,
  bluetooth: Bluetooth,
  vibrator: Vibrate,
  mic: Mic,
  proximity: Scan,
};
function Illustration({ id, index = 0 }) {
  const Symbol = symbols[id];
  if (id === "charger")
    return (
      <div className="ev-art">
        <Plug size={64} strokeWidth={1.3} />
      </div>
    );
  if (id === "box")
    return (
      <div className="ev-art">
        <Package size={64} strokeWidth={1.3} />
      </div>
    );
  const clean =
    (id === "spots" && index === 3) ||
    (["lines", "discoloration"].includes(id) && index === 2);
  return (
    <div className="ev-art">
      <svg
        viewBox="0 0 120 110"
        fill="none"
        stroke="#303638"
        strokeWidth="1.7"
        aria-hidden="true"
      >
        <rect x="35" y="9" width="50" height="90" rx="7" />
        <path d="M50 15h20M54 92h12" />
        {id === "glass" && (
          <path d="m48 26 16 20-12 13 18 25M64 46l14-10M52 59l-11 7" />
        )}
        {id === "body" && <path d="m40 30 7 8-7 9m38 11-8 9 8 10" />}
        {id === "panel" && (
          <path
            d="m37 19 18 15-12 20 20 17-10 24"
            stroke="var(--green)"
            strokeWidth="5"
          />
        )}
        {(id === "spots" || id === "display") && !clean && (
          <g fill="var(--green)" stroke="none">
            <circle cx="56" cy="46" r={index === 0 ? 12 : 4} />
            <circle cx="72" cy="70" r="4" />
            {index === 1 && <circle cx="48" cy="76" r="4" />}
          </g>
        )}
        {id === "lines" && !clean && (
          <path
            d={
              index === 0 ? "M49 21v65M61 21v65M72 21v65" : "M39 22v65M81 22v65"
            }
            stroke="var(--green)"
            strokeWidth={index === 0 ? 2 : 6}
          />
        )}
        {id === "discoloration" && !clean && (
          <ellipse
            cx="60"
            cy="54"
            rx={index === 0 ? 22 : 12}
            ry="24"
            fill="var(--green)"
            opacity=".5"
            stroke="none"
          />
        )}
        {Symbol && (
          <g>
            <path d="m82 70 17 29H65z" fill="var(--green)" stroke="white" />
            <path d="M82 80v9m0 4v2" stroke="white" />
          </g>
        )}
      </svg>
      {Symbol && <Symbol className="ev-symbol" size={27} strokeWidth={1.5} />}{" "}
      {clean && <Sparkles className="ev-symbol" color="var(--green)" size={30} />}
    </div>
  );
}
function Cards({ items, answers, onChange }) {
  return (
    <div className="ev-cards">
      {items.map(([id, label]) => (
        <button
          type="button"
          className={"ev-option " + (answers[id] === "Yes" ? "selected" : "")}
          aria-pressed={answers[id] === "Yes"}
          key={id}
          onClick={() => onChange(id, answers[id] === "Yes" ? "No" : "Yes")}
        >
          <Illustration id={id} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
const headings = {
  basic: [
    "Tell us more about your device?",
    "Please answer a few questions about your device.",
  ],
  defects: [
    "Select screen/body defects that are applicable!",
    "Please provide correct details",
  ],
  screen: ["Screen Condition", "Please provide correct details"],
  functions: [
    "Functional or Physical Problems",
    "Please choose appropriate condition to get accurate quote",
  ],
  accessories: [
    "Do you have the following?",
    "Please select accessories which are available",
  ],
};
export default function Assessment({ step, answers, onChange, onNext }) {
  const valid =
    step === "basic"
      ? basicQuestions.every((q) => q.choices.includes(answers[q.id]))
      : step === "screen"
        ? details.every((q) => q.choices.includes(answers[q.id]))
        : true;
  return (
    <>
      <header className="ev-heading">
        <h1>{headings[step][0]}</h1>
        <p>{headings[step][1]}</p>
      </header>
      {step === "basic" &&
        basicQuestions.map((q) => (
          <fieldset className="ev-question" key={q.id}>
            <legend>{q.label}</legend>
            <p>{q.hint}</p>
            <div className="ev-radio-row">
              {q.choices.map((value) => (
                <label
                  className={answers[q.id] === value ? "selected" : ""}
                  key={value}
                >
                  <input
                    type="radio"
                    name={q.id}
                    checked={answers[q.id] === value}
                    onChange={() => onChange(q.id, value)}
                  />
                  {value}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      {step === "screen" &&
        details.map((q) => (
          <fieldset className="ev-question" key={q.id}>
            <legend>{q.label}</legend>
            <p>{q.hint}</p>
            <div className="ev-cards">
              {q.choices.map((value, index) => (
                <label
                  className={
                    "ev-option " + (answers[q.id] === value ? "selected" : "")
                  }
                  key={value}
                >
                  <input
                    className="ev-hidden-radio"
                    type="radio"
                    name={q.id}
                    checked={answers[q.id] === value}
                    onChange={() => onChange(q.id, value)}
                  />
                  <Illustration id={q.id} index={index} />
                  <span>{value}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      {step === "defects" && (
        <Cards items={defects} {...{ answers, onChange }} />
      )}
      {step === "functions" && (
        <Cards items={functions} {...{ answers, onChange }} />
      )}
      {step === "accessories" && (
        <Cards items={accessories} {...{ answers, onChange }} />
      )}
      <div className="ev-next">
        <button className="ev-button" disabled={!valid} onClick={onNext}>
          Continue →
        </button>
      </div>
    </>
  );
}
export function DemoLogin({ model, name, onClose, onLogin }) {
  const [mobile, setMobile] = useState("");
  const [agreed, setAgreed] = useState(true);
  const dialog = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const node = dialog.current;
    node.showModal();
    return () => {
      node.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="ev-login"
      onCancel={onClose}
      aria-labelledby="ev-login-title"
    >
      <button className="ev-close" onClick={onClose} aria-label="Close login">
        <X />
      </button>
      <div className="ev-login-grid">
        <div className="ev-login-art">
          <h2 id="ev-login-title">Login/Signup</h2>
          <div>
            <KeyRound size={65} />
            <Users size={105} />
            <LockKeyhole size={80} />
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (/^\d{10}$/.test(mobile) && agreed) onLogin(mobile);
          }}
        >
          <div className="ev-login-device">
            <DeviceImage model={model} />
            <div>
              <h3>{name}</h3>
              <p>Selling Price</p>
              <strong className="ev-price">₹ XX,XXX</strong>
            </div>
          </div>
          <p className="ev-unlock">
            <LockKeyhole size={16} />
            Login to unlock the best price
          </p>
          <label htmlFor="ev-mobile">Enter your phone number</label>
          <div className="ev-mobile">
            <span>+91</span>
            <input
              autoFocus
              id="ev-mobile"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="Enter your Mobile"
              maxLength={10}
              value={mobile}
              onChange={(e) =>
                setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))
              }
            />
          </div>
          <label className="ev-consent">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            I agree to the Terms and Conditions &amp; Privacy Policy
          </label>
          <button
            className="ev-button"
            disabled={!/^\d{10}$/.test(mobile) || !agreed}
          >
            CONTINUE
          </button>
        </form>
      </div>
    </dialog>
  );
}
