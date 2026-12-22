const DEFAULT_BRAND = 'SOREĽ'
const DEFAULT_DESCRIPTION =
  'Sell your used smartphone directly to SOREĽ with doorstep pickup, transparent physical inspection, and verified payouts across Kanyakumari, Tirunelveli, Thoothukudi, and Tenkasi.'

const DEFAULT_FAQS = [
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

function normalizeOrigin(origin) {
  return String(origin || '').trim().replace(/\/+$/, '')
}

function buildAbsoluteUrl(origin, pathname) {
  const cleanOrigin = normalizeOrigin(origin)
  const cleanPath = pathname === '/' ? '/' : `/${String(pathname || '').replace(/^\/+/, '').replace(/\/+$/, '')}`
  return cleanOrigin ? `${cleanOrigin}${cleanPath}` : ''
}

function buildBreadcrumbs(origin, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], idx) => {
      const url = buildAbsoluteUrl(origin, path)
      return {
        '@type': 'ListItem',
        position: idx + 1,
        name,
        ...(url ? { item: url } : {}),
      }
    }),
  }
}

/**
 * Computes route-specific SEO metadata, robots directives, canonical URL,
 * and honest schema.org JSON-LD (grounded strictly in visible content).
 * Shared between browser navigation (Layout.jsx) and build-time prerendering.
 */
export function getRouteSeo(
  pathname,
  {
    origin = '',
    brandName = DEFAULT_BRAND,
    brandDescription = DEFAULT_DESCRIPTION,
    brands = [],
    models = [],
    faqs = [],
  } = {}
) {
  const cleanPath =
    !pathname || pathname === '/' ? '/' : `/${String(pathname).replace(/^\/+/, '').replace(/\/+$/, '')}`
  const segments = cleanPath === '/' ? [] : cleanPath.slice(1).split('/')
  const [section = '', item = '', modelId = '', step = ''] = segments
  const cleanOrigin = normalizeOrigin(origin)
  const imageUrl = cleanOrigin ? `${cleanOrigin}/social-card.png` : '/social-card.png'
  const logoUrl = cleanOrigin ? `${cleanOrigin}/favicon.svg` : '/favicon.svg'

  const baseOrganization = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: brandName,
    ...(cleanOrigin ? { url: cleanOrigin } : {}),
    logo: logoUrl,
    areaServed: [
      { '@type': 'AdministrativeArea', name: 'Kanyakumari, Tamil Nadu, India' },
      { '@type': 'AdministrativeArea', name: 'Tirunelveli, Tamil Nadu, India' },
      { '@type': 'AdministrativeArea', name: 'Thoothukudi, Tamil Nadu, India' },
      { '@type': 'AdministrativeArea', name: 'Tenkasi, Tamil Nadu, India' },
    ],
  }

  // Homepage
  if (cleanPath === '/') {
    const visibleFaqs = Array.isArray(faqs) && faqs.length > 0 ? faqs : DEFAULT_FAQS
    return {
      title: `Sell Your Used Phone in Tamil Nadu | ${brandName}`,
      description: brandDescription,
      robots: 'index, follow',
      canonical: buildAbsoluteUrl(cleanOrigin, '/'),
      ogImage: imageUrl,
      isNotFound: false,
      structuredData: [
        baseOrganization,
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: brandName,
          ...(cleanOrigin ? { url: cleanOrigin } : {}),
        },
        {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: visibleFaqs.map((f) => ({
            '@type': 'Question',
            name: f.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: f.answer,
            },
          })),
        },
      ],
    }
  }

  // Non-public / private / transactional routes -> noindex, nofollow
  if (['admin', 'login', 'account', 'booking'].includes(section)) {
    const titleMap = {
      admin: `Admin Portal | ${brandName}`,
      login: `Sign In | ${brandName}`,
      account: `Your Account | ${brandName}`,
      booking: `Booking Confirmation | ${brandName}`,
    }
    return {
      title: titleMap[section],
      description: `Manage your ${brandName} smartphone pickup account and orders.`,
      robots: 'noindex, nofollow',
      canonical: '',
      ogImage: imageUrl,
      isNotFound: false,
      structuredData: [],
    }
  }

  // Public utility pages
  if (cleanPath === '/track') {
    return {
      title: `Track Your Smartphone Pickup Order | ${brandName}`,
      description: `Track doorstep pickup, physical inspection status, final purchase offer, and payout progress for your ${brandName} booking.`,
      robots: 'index, follow',
      canonical: buildAbsoluteUrl(cleanOrigin, '/track'),
      ogImage: imageUrl,
      isNotFound: false,
      structuredData: [buildBreadcrumbs(cleanOrigin, [['Home', '/'], ['Track Order', '/track']])],
    }
  }

  if (cleanPath === '/contact') {
    return {
      title: `Doorstep Pickup Coverage & Support in Tamil Nadu | ${brandName}`,
      description: `Check live PIN code serviceability across Kanyakumari, Tirunelveli, Thoothukudi, and Tenkasi or reach ${brandName} pickup support.`,
      robots: 'index, follow',
      canonical: buildAbsoluteUrl(cleanOrigin, '/contact'),
      ogImage: imageUrl,
      isNotFound: false,
      structuredData: [buildBreadcrumbs(cleanOrigin, [['Home', '/'], ['Contact & Support', '/contact']])],
    }
  }

  if (cleanPath === '/image-credits') {
    return {
      title: `Device Image Credits | ${brandName}`,
      description: `Attribution and licensing credits for smartphone catalogue photography used on ${brandName}.`,
      robots: 'index, follow',
      canonical: buildAbsoluteUrl(cleanOrigin, '/image-credits'),
      ogImage: imageUrl,
      isNotFound: false,
      structuredData: [buildBreadcrumbs(cleanOrigin, [['Home', '/'], ['Image Credits', '/image-credits']])],
    }
  }

  // Sell catalogue & model routes
  if (section === 'sell') {
    if (!item) {
      return {
        title: `Sell Old Mobile Phone Online — Select Brand | ${brandName}`,
        description: `Choose your smartphone brand to get a transparent resale estimate and doorstep pickup across Tamil Nadu with ${brandName}.`,
        robots: 'index, follow',
        canonical: buildAbsoluteUrl(cleanOrigin, '/sell'),
        ogImage: imageUrl,
        isNotFound: false,
        structuredData: [buildBreadcrumbs(cleanOrigin, [['Home', '/'], ['Sell Phone', '/sell']])],
      }
    }

    const brand = brands.find((b) => b.id === item)
    if (!brand) {
      return {
        title: `Device Unavailable | ${brandName}`,
        description: `The requested smartphone brand is not currently available on ${brandName}.`,
        robots: 'noindex, nofollow',
        canonical: '',
        ogImage: imageUrl,
        isNotFound: true,
        structuredData: [],
      }
    }

    if (!modelId) {
      return {
        title: `Sell Old ${brand.name} Mobile Phone in Tamil Nadu | ${brandName}`,
        description: `Select your ${brand.name} smartphone model to check its estimated resale value and book doorstep pickup with ${brandName}.`,
        robots: 'index, follow',
        canonical: buildAbsoluteUrl(cleanOrigin, `/sell/${brand.id}`),
        ogImage: imageUrl,
        isNotFound: false,
        structuredData: [
          buildBreadcrumbs(cleanOrigin, [
            ['Home', '/'],
            ['Sell Phone', '/sell'],
            [`Sell ${brand.name}`, `/sell/${brand.id}`],
          ]),
        ],
      }
    }

    const model = models.find((m) => m.id === modelId && m.brandId === brand.id)
    if (!model) {
      return {
        title: `Device Unavailable | ${brandName}`,
        description: `The requested smartphone model is not currently available on ${brandName}.`,
        robots: 'noindex, nofollow',
        canonical: '',
        ogImage: imageUrl,
        isNotFound: true,
        structuredData: [],
      }
    }

    // Assessment / estimate / pickup sub-steps are interactive checkout steps -> noindex
    if (step) {
      const stepLabel =
        { estimate: 'Price Estimate', pickup: 'Pickup Booking' }[step] || 'Condition Assessment'
      return {
        title: `${stepLabel} · ${model.name} | ${brandName}`,
        description: `Complete ${stepLabel.toLowerCase()} for your ${model.name} with ${brandName}.`,
        robots: 'noindex, nofollow',
        canonical: buildAbsoluteUrl(cleanOrigin, `/sell/${brand.id}/${model.id}`),
        ogImage: imageUrl,
        isNotFound: false,
        structuredData: [],
      }
    }

    return {
      title: `Sell Old ${model.name} — Check Resale Value | ${brandName}`,
      description: `Check the estimated buyback value of your ${model.name} and schedule a doorstep inspection across Kanyakumari, Tirunelveli, Thoothukudi, and Tenkasi with ${brandName}.`,
      robots: 'index, follow',
      canonical: buildAbsoluteUrl(cleanOrigin, `/sell/${brand.id}/${model.id}`),
      ogImage: imageUrl,
      isNotFound: false,
      structuredData: [
        buildBreadcrumbs(cleanOrigin, [
          ['Home', '/'],
          ['Sell Phone', '/sell'],
          [brand.name, `/sell/${brand.id}`],
          [model.name, `/sell/${brand.id}/${model.id}`],
        ]),
      ],
    }
  }

  // Fallback 404
  return {
    title: `Page Not Found | ${brandName}`,
    description: `The requested page could not be found on ${brandName}.`,
    robots: 'noindex, nofollow',
    canonical: '',
    ogImage: imageUrl,
    isNotFound: true,
    structuredData: [],
  }
}

function upsertMeta(selector, attrName, attrValue, content) {
  let el = document.querySelector(selector)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attrName, attrValue)
    document.head.appendChild(el)
  }
  el.setAttribute('content', content)
}

export function applyDocumentSeo(seo) {
  if (typeof document === 'undefined' || !seo) return
  document.title = seo.title
  upsertMeta('meta[name="description"]', 'name', 'description', seo.description)
  upsertMeta('meta[name="robots"]', 'name', 'robots', seo.robots || 'index, follow')
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', seo.title)
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', seo.description)
  upsertMeta('meta[property="og:image"]', 'property', 'og:image', seo.ogImage)
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', seo.title)
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', seo.description)
  upsertMeta('meta[name="twitter:image"]', 'name', 'twitter:image', seo.ogImage)

  if (seo.canonical) {
    upsertMeta('meta[property="og:url"]', 'property', 'og:url', seo.canonical)
    let link = document.querySelector('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.setAttribute('rel', 'canonical')
      document.head.appendChild(link)
    }
    link.setAttribute('href', seo.canonical)
  } else {
    document.querySelector('link[rel="canonical"]')?.remove()
    document.querySelector('meta[property="og:url"]')?.remove()
  }

  const existingLd = document.getElementById('sorel-jsonld')
  if (Array.isArray(seo.structuredData) && seo.structuredData.length > 0) {
    const script = existingLd || document.createElement('script')
    script.id = 'sorel-jsonld'
    script.type = 'application/ld+json'
    script.textContent = JSON.stringify(
      seo.structuredData.length === 1 ? seo.structuredData[0] : seo.structuredData
    )
    if (!existingLd) document.head.appendChild(script)
  } else if (existingLd) {
    existingLd.remove()
  }
}
