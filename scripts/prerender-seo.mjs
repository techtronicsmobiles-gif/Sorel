import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { brands } from '../src/data/brands.js'
import { models } from '../src/data/models.js'
import { variants } from '../src/data/variants.js'
import { getRouteSeo } from '../src/lib/seo.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DIST = path.join(ROOT, 'dist')

function loadOriginFromEnv() {
  if (process.env.VITE_SITE_ORIGIN) return process.env.VITE_SITE_ORIGIN.trim().replace(/\/+$/, '')
  for (const file of ['.env.local', '.env']) {
    const full = path.join(ROOT, file)
    if (!fs.existsSync(full)) continue
    for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*VITE_SITE_ORIGIN\s*=\s*(.+)\s*$/)
      if (m) {
        const val = m[1].trim().replace(/^['"]|['"]$/g, '').replace(/\/+$/, '')
        if (val) return val
      }
    }
  }
  return ''
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeXml(str) {
  return escapeHtml(str).replace(/'/g, '&apos;')
}

function renderShell(mainHtml) {
  return `<header class="site-header"><div class="wrap header-inner"><a href="/" class="brand"><img src="/favicon.svg" width="37" height="37" alt="SOREĽ"><span>SOREĽ</span></a><nav class="nav" aria-label="Main navigation"><a href="/">Home</a><a href="/sell">Sell Phone</a><a href="/#how-it-works">How it works</a><a href="/track">Track order</a><a href="/contact">Contact</a></nav></div></header><main id="main">${mainHtml}</main><footer class="footer"><div class="wrap footer-inner"><div><a href="/" class="brand">SOREĽ</a><p>Smartphone buyback across Kanyakumari, Tirunelveli, Thoothukudi, and Tenkasi in Tamil Nadu.</p></div><nav aria-label="Footer"><a href="/sell">Sell your phone</a><a href="/track">Track order</a><a href="/contact">Support</a><a href="/image-credits">Image credits</a></nav></div></footer>`
}

function injectRouteIntoTemplate(templateHtml, seo, bodyHtml) {
  let html = templateHtml
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(seo.title)}</title>`)
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(seo.description)}" />`
  )
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtml(seo.robots)}" />`
  )
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`
  )
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`
  )
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`
  )
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`
  )

  const extraHead = []
  if (seo.canonical) {
    extraHead.push(`<link rel="canonical" href="${escapeHtml(seo.canonical)}" />`)
    extraHead.push(`<meta property="og:url" content="${escapeHtml(seo.canonical)}" />`)
  }
  if (Array.isArray(seo.structuredData) && seo.structuredData.length > 0) {
    const ld = seo.structuredData.length === 1 ? seo.structuredData[0] : seo.structuredData
    extraHead.push(`<script id="sorel-jsonld" type="application/ld+json">${JSON.stringify(ld)}</script>`)
  }
  if (extraHead.length > 0) {
    html = html.replace('</head>', `    ${extraHead.join('\n    ')}\n  </head>`)
  }

  html = html.replace(
    /<div id="root">[\s\S]*?<\/div>/i,
    `<div id="root">${renderShell(bodyHtml)}</div>`
  )
  return html
}

function writePage(relPath, html) {
  const full = path.join(DIST, relPath)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, html, 'utf8')
}

function run() {
  const templatePath = path.join(DIST, 'index.html')
  if (!fs.existsSync(templatePath)) {
    throw new Error('dist/index.html not found. Run vite build first.')
  }
  const templateHtml = fs.readFileSync(templatePath, 'utf8')
  const origin = loadOriginFromEnv()
  const today = new Date().toISOString().slice(0, 10)
  const indexablePaths = []

  // 1. Homepage
  {
    const seo = getRouteSeo('/', { origin, brands, models })
    const brandLinks = brands
      .slice(0, 12)
      .map((b) => `<li><a href="/sell/${escapeHtml(b.id)}">Sell old ${escapeHtml(b.name)} phone</a></li>`)
      .join('')
    const popularLinks = models
      .filter((m) => m.popular)
      .slice(0, 8)
      .map((m) => `<li><a href="/sell/${escapeHtml(m.brandId)}/${escapeHtml(m.id)}">Sell ${escapeHtml(m.name)}</a></li>`)
      .join('')
    const body = `<div class="wrap home"><section class="hero"><div class="hero-copy"><h1>Sell your old phone. Get its best value.</h1><p>${escapeHtml(seo.description)}</p><div class="hero-actions"><a class="button lime" href="/sell">Sell your phone</a><a class="button ghost" href="/contact">Check pickup coverage</a></div></div></section><section class="home-section"><h2>Sell by brand</h2><ul>${brandLinks}</ul></section><section class="home-section"><h2>Popular phones to sell</h2><ul>${popularLinks}</ul></section><section class="home-section"><h2>Doorstep pickup coverage</h2><p>Serving Kanyakumari, Tirunelveli, Thoothukudi, and Tenkasi districts in Tamil Nadu.</p></section></div>`
    writePage('index.html', injectRouteIntoTemplate(templateHtml, seo, body))
    indexablePaths.push({ path: '/', priority: '1.0', changefreq: 'weekly' })
  }

  // 2. /sell (All brands)
  {
    const seo = getRouteSeo('/sell', { origin, brands, models })
    const list = brands
      .map((b) => `<li><a href="/sell/${escapeHtml(b.id)}">${escapeHtml(b.name)}</a></li>`)
      .join('')
    const body = `<div class="wrap page"><h1>Sell Old Mobile Phone</h1><p>${escapeHtml(seo.description)}</p><ul>${list}</ul></div>`
    writePage('sell/index.html', injectRouteIntoTemplate(templateHtml, seo, body))
    indexablePaths.push({ path: '/sell', priority: '0.9', changefreq: 'weekly' })
  }

  // 3. /sell/<brand> and /sell/<brand>/<model>
  for (const brand of brands) {
    const brandPath = `/sell/${brand.id}`
    const brandModels = models.filter((m) => m.brandId === brand.id)
    const brandSeo = getRouteSeo(brandPath, { origin, brands, models })
    const modelLinks = brandModels
      .map((m) => `<li><a href="/sell/${escapeHtml(brand.id)}/${escapeHtml(m.id)}">${escapeHtml(m.name)}</a></li>`)
      .join('')
    const brandBody = `<div class="wrap page"><nav aria-label="Breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/sell">Sell Phone</a> &rsaquo; <span>${escapeHtml(brand.name)}</span></nav><h1>Sell Old ${escapeHtml(brand.name)} Mobile Phone</h1><p>${escapeHtml(brandSeo.description)}</p><ul>${modelLinks}</ul></div>`
    writePage(path.join('sell', brand.id, 'index.html'), injectRouteIntoTemplate(templateHtml, brandSeo, brandBody))
    indexablePaths.push({ path: brandPath, priority: '0.8', changefreq: 'weekly' })

    for (const model of brandModels) {
      const modelPath = `/sell/${brand.id}/${model.id}`
      const modelVariants = variants.filter((v) => v.modelId === model.id)
      const modelSeo = getRouteSeo(modelPath, { origin, brands, models })
      const varList = modelVariants
        .map((v) => `<li>${escapeHtml([v.ram, v.storage].filter(Boolean).join(' / '))}</li>`)
        .join('')
      const modelBody = `<div class="wrap page"><nav aria-label="Breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/sell">Sell Phone</a> &rsaquo; <a href="/sell/${escapeHtml(brand.id)}">${escapeHtml(brand.name)}</a> &rsaquo; <span>${escapeHtml(model.name)}</span></nav><h1>Sell Old ${escapeHtml(model.name)}</h1><p>${escapeHtml(modelSeo.description)}</p>${varList ? `<h2>Supported variants</h2><ul>${varList}</ul>` : ''}</div>`
      writePage(
        path.join('sell', brand.id, model.id, 'index.html'),
        injectRouteIntoTemplate(templateHtml, modelSeo, modelBody)
      )
      indexablePaths.push({ path: modelPath, priority: '0.7', changefreq: 'weekly' })
    }
  }

  // 4. /contact, /track, /image-credits
  for (const [p, heading, extra] of [
    [
      '/contact',
      'Contact & pickup support',
      '<p>Verify live 6-digit PIN code serviceability across Kanyakumari, Tirunelveli, Thoothukudi, and Tenkasi districts in Tamil Nadu.</p>',
    ],
    [
      '/track',
      'Track your order',
      '<p>Track your SOREĽ smartphone pickup, physical inspection, final purchase offer, and payout status.</p>',
    ],
    [
      '/image-credits',
      'Device image credits',
      '<p>Attribution and licensing credits for smartphone images displayed on SOREĽ.</p>',
    ],
  ]) {
    const seo = getRouteSeo(p, { origin, brands, models })
    const body = `<div class="wrap page"><h1>${escapeHtml(heading)}</h1>${extra}</div>`
    writePage(path.join(p.slice(1), 'index.html'), injectRouteIntoTemplate(templateHtml, seo, body))
    indexablePaths.push({ path: p, priority: p === '/image-credits' ? '0.3' : '0.6', changefreq: 'monthly' })
  }

  // 5. Real static 404.html (served with HTTP 404 on Vercel & Cloudflare Pages for unknown routes)
  {
    const notFoundSeo = getRouteSeo('/404-not-found', { origin, brands, models })
    const body = `<div class="wrap page"><h1>Page not found</h1><p>Check the address or return to the SOREĽ homepage.</p><p><a class="button" href="/">Return home</a></p></div>`
    writePage('404.html', injectRouteIntoTemplate(templateHtml, notFoundSeo, body))
  }

  // 6. Generate dist/sitemap.xml (only indexable public pages; never /admin, /account, /login, /booking)
  const sitemapOrigin = origin || 'https://sorel.in'
  const urlEntries = indexablePaths
    .map(
      (entry) =>
        `  <url>\n    <loc>${escapeXml(sitemapOrigin + entry.path)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
    )
    .join('\n')
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries}\n</urlset>\n`
  fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sitemapXml, 'utf8')

  // 7. Update dist/robots.txt with Sitemap line when origin is configured
  const robotsBase = fs.readFileSync(path.join(ROOT, 'public', 'robots.txt'), 'utf8').trim()
  const robotsFinal = origin
    ? `${robotsBase}\n\nSitemap: ${origin}/sitemap.xml\n`
    : `${robotsBase}\n`
  fs.writeFileSync(path.join(DIST, 'robots.txt'), robotsFinal, 'utf8')

  console.log(
    `[SOREĽ SEO] Prerendered ${indexablePaths.length} public pages + 404.html + sitemap.xml (${origin || 'relative origin — set VITE_SITE_ORIGIN for production canonicals'}).`
  )
}

run()
