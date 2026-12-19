import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  BadgeIndianRupee,
  CalendarCheck2,
  Check,
  ChevronDown,
  CircleCheck,
  CircleHelp,
  ClipboardCheck,
  HandCoins,
  MapPin,
  PackageCheck,
  ShieldCheck,
  Smartphone,
  Truck,
} from 'lucide-react'
import { BrandCard, ModelCard } from '../components/UI'
import { getBrands, getPopularModels } from '../services/catalogue'
import { serviceAreas } from '../data/serviceAreas'
import { brandName } from '../brand'

const features = [
  [BadgeIndianRupee, 'Transparent pricing', 'See every adjustment'],
  [Truck, 'Doorstep pickup', 'Choose a convenient slot'],
  [ShieldCheck, 'Verified handover', 'Review your final offer'],
]
const steps = [
  [Smartphone, 'Select your phone', 'Choose the exact model and storage size.'],
  [
    ClipboardCheck,
    'Check its condition',
    'Answer a few questions to see your estimate.',
  ],
  [PackageCheck, 'Schedule a pickup', 'Choose a serviceable address and time.'],
  [
    HandCoins,
    'Review the offer',
    'Approve the inspected value before payment.',
  ],
]
const faq = [
  [
    'How is my phone valued?',
    'Your model, storage and condition determine the estimate. You can review the base value and deductions before booking. All prices in this preview are illustrative.',
  ],
  [
    'Which locations are supported?',
    'Demo pickup slots are available for selected PIN codes in Tamil Nadu. Check your PIN on the support page.',
  ],
  [
    'What should I do before pickup?',
    'Back up your data, remove your SIM card and sign out of device accounts. Reset the phone before handing it over.',
  ],
  [
    'Will this preview create a real booking?',
    'This preview saves a demo booking in this browser. No pickup, OTP or payment is sent.',
  ],
]
export default function Home() {
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])
  return (
    <div className="wrap home">
      <section className="hero">
        <div className="hero-copy">
          <div className="hero-label">
            <span />
            Smartphone resale
          </div>
          <h1>
            Sell your old phone.
            <br />
            <em>Get its best value.</em>
          </h1>
          <p>
            Give your phone a second life with {brandName}. Get a clear estimate
            and arrange pickup at your doorstep.
          </p>
          <div className="hero-actions">
            <Link className="button lime" to="/sell">
              <Smartphone size={18} />
              Sell your phone
            </Link>
            <Link className="button ghost" to="/sell?mode=value">
              Check phone value
            </Link>
          </div>
        </div>
      </section>
      <div className="trust-strip">
        {features.map(([Icon, title, text]) => (
          <div key={title}>
            <span className="icon-tile">
              <Icon size={23} />
            </span>
            <div>
              <b>{title}</b>
              <small>{text}</small>
            </div>
          </div>
        ))}
      </div>
      <section className="home-section">
        <div className="section-title">
          <div>
            <h2>Sell by brand</h2>
            <p>Choose your phone brand to get started.</p>
          </div>
          <Link className="text-link" to="/sell">
            View all brands
          </Link>
        </div>
        <div className="brand-grid home-brands">
          {getBrands()
            .slice(0, 6)
            .map((brand) => (
              <BrandCard key={brand.id} brand={brand} />
            ))}
        </div>
      </section>
      <section className="home-section" id="how-it-works">
        <div className="section-title">
          <div>
            <h2>How it works</h2>
            <p>From your first estimate to your final offer.</p>
          </div>
        </div>
        <div className="steps-grid">
          {steps.map(([Icon, title, text], i) => (
            <article key={title}>
              <div className="step-icon">
                <Icon />
                <span>{i + 1}</span>
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="home-section">
        <div className="section-title">
          <div>
            <h2>Popular phones to sell</h2>
            <p>Go straight to your model.</p>
          </div>
          <Link className="text-link" to="/sell">
            Browse phones
          </Link>
        </div>
        <div className="model-grid">
          {getPopularModels()
            .slice(0, 4)
            .map((model) => (
              <ModelCard key={model.id} model={model} />
            ))}
        </div>
      </section>
      <section className="pickup-banner">
        <div>
          <div className="inline-label">
            <MapPin size={18} />
            Tamil Nadu
          </div>
          <h2>Pickup at your doorstep.</h2>
          <p>
            Choose a pickup slot at a supported PIN code. Review the inspection
            and final offer before you approve the sale.
          </p>
          <Link className="button" to="/contact">
            Check pickup coverage
          </Link>
        </div>
        <ul>
          {serviceAreas.map((a) => (
            <li key={a.city}>
              <Check size={17} />
              {a.city}
            </li>
          ))}
        </ul>
      </section>
      <section className="home-section">
        <div className="section-title">
          <h2>Seller perspectives</h2>
        </div>
        <div className="quote">
          <CircleCheck />
          <div>
            <blockquote>
              “I want to know what affects my estimate before I arrange a
              pickup.”
            </blockquote>
            <p>Illustrative seller perspective · Demo</p>
          </div>
        </div>
      </section>
      <section className="home-section faq">
        <div>
          <CircleHelp />
          <h2>Frequently asked questions</h2>
        </div>
        <div>
          {faq.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <ChevronDown size={17} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="final-cta">
        <div>
          <CalendarCheck2 />
          <h2>Ready to value your phone?</h2>
        </div>
        <Link className="button lime" to="/sell">
          Sell your phone
        </Link>
      </section>
    </div>
  )
}
