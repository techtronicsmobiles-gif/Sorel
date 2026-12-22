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
import HomeBanners from '../components/HomeBanners'
import { useCatalogue } from '../services/catalogue'
import { useServiceAreas } from '../services/locations'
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

const fallbackFaqs = [
  {
    question: 'Where does SOREĽ currently offer doorstep pickup?',
    answer:
      'SOREĽ currently operates doorstep pickup and physical inspection across Kanyakumari, Tirunelveli, Thoothukudi (Tuticorin), and Tenkasi districts in Tamil Nadu.',
  },
  {
    question: 'Is the online estimate the final price?',
    answer:
      'The online estimate is calculated by our server using your selected model, variant, and declared condition. Our team physically inspects the device at pickup and sends a final offer that you are free to accept or reject.',
  },
  {
    question: 'What should I do before pickup?',
    answer:
      'Back up your data, remove your SIM/SD card, sign out of iCloud or Google accounts, and keep a valid government ID ready for ownership verification.',
  },
  {
    question: 'When and how do I get paid?',
    answer:
      'Once you accept the final purchase offer and verification is complete, payment is processed via UPI, IMPS, NEFT, bank transfer, or cash as agreed and recorded against your order.',
  },
]

export default function Home() {
  const { hash } = useLocation()
  const { brands, models, faqs } = useCatalogue()
  const { districts, serviceAreas } = useServiceAreas()

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])

  const popularModels = models.filter((m) => m.popular)
  const activeLocations =
    districts.length > 0
      ? districts.map((d) => d.name)
      : serviceAreas.map((a) => a.district || a.city)
  const faqList = faqs.length > 0 ? faqs : fallbackFaqs

  return (
    <div className="wrap home">
      <HomeBanners><section className="hero">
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
      </section></HomeBanners>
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
          {brands.slice(0, 6).map((brand) => (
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
          {popularModels.slice(0, 4).map((model) => (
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
          {activeLocations.map((loc) => (
            <li key={loc}>
              <Check size={17} />
              {loc}
            </li>
          ))}
        </ul>
      </section>
      <section className="home-section">
        <div className="section-title">
          <h2>Why sellers choose {brandName}</h2>
        </div>
        <div className="quote">
          <CircleCheck />
          <div>
            <blockquote>
              “Every online estimate is followed by a transparent doorstep
              inspection and a written final offer that you control.”
            </blockquote>
            <p>{brandName} Direct Buyback Guarantee · Tamil Nadu</p>
          </div>
        </div>
      </section>
      <section className="home-section faq">
        <div>
          <CircleHelp />
          <h2>Frequently asked questions</h2>
        </div>
        <div>
          {faqList.map((item) => (
            <details key={item.id || item.question}>
              <summary>
                {item.question}
                <ChevronDown size={17} />
              </summary>
              <p>{item.answer}</p>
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
