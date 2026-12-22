import fs from 'fs'
import path from 'path'
import { describe, it, expect } from 'vitest'
import { getRouteSeo } from '@/lib/seo'
import { getCustomAssessmentQuestions } from '@/services/catalogue'
import { calculateServerValuation } from '@/lib/pricing'
import { mapLegacyAnswersToDbCodes } from '../api/_lib/customer-routes.js'
import { brands } from '@/data/brands'
import { models } from '@/data/models'

describe('Technical SEO, Dynamic Assessment Questions & Anti-Bot Wiring', () => {
  it('generates unique indexable metadata, canonical URLs, and honest JSON-LD for public routes', () => {
    const origin = 'https://sorel.in'
    const home = getRouteSeo('/', { origin, brands, models })
    expect(home.robots).toBe('index, follow')
    expect(home.canonical).toBe('https://sorel.in/')
    expect(home.title).toContain('SOREĽ')
    expect(home.structuredData.map((d) => d['@type'])).toEqual(['Organization', 'WebSite', 'FAQPage'])
    // Must not fabricate a LocalBusiness street address
    expect(home.structuredData.some((d) => d['@type'] === 'LocalBusiness')).toBe(false)

    const brandSeo = getRouteSeo('/sell/apple', { origin, brands, models })
    expect(brandSeo.robots).toBe('index, follow')
    expect(brandSeo.canonical).toBe('https://sorel.in/sell/apple')
    expect(brandSeo.title).toContain('Apple')
    expect(brandSeo.structuredData[0]['@type']).toBe('BreadcrumbList')

    const appleModel = models.find((m) => m.brandId === 'apple')
    expect(appleModel).toBeTruthy()
    const modelSeo = getRouteSeo(`/sell/apple/${appleModel.id}`, { origin, brands, models })
    expect(modelSeo.robots).toBe('index, follow')
    expect(modelSeo.canonical).toBe(`https://sorel.in/sell/apple/${appleModel.id}`)
    expect(modelSeo.title).toContain(appleModel.name)
    expect(modelSeo.title).not.toBe(brandSeo.title)
  })

  it('marks private, admin, auth, assessment sub-steps, and 404 routes as noindex, nofollow', () => {
    const origin = 'https://sorel.in'
    const appleModel = models.find((m) => m.brandId === 'apple')
    for (const p of ['/admin', '/admin/orders', '/login', '/account/orders', '/booking/abc', `/sell/apple/${appleModel.id}/basic`, '/nonexistent-xyz']) {
      const seo = getRouteSeo(p, { origin, brands, models })
      expect(seo.robots, `Expected noindex for ${p}`).toBe('noindex, nofollow')
    }
    expect(getRouteSeo('/nonexistent-xyz', { origin, brands, models }).isNotFound).toBe(true)
  })

  it('filters admin-added custom assessment questions cleanly and prices them on the server', () => {
    const dbQuestions = [
      {
        id: 'q-base',
        code: 'display_condition',
        category: 'display',
        question_text: 'Display condition',
        is_active: true,
        assessment_options: [{ id: 'o1', code: 'flawless', label: 'Flawless', deduction_type: 'percentage', deduction_value: 0, is_active: true }],
      },
      {
        id: 'q-custom',
        code: 'official_warranty',
        category: 'accessories',
        question_text: 'Is the device under official Indian warranty?',
        is_active: true,
        assessment_options: [
          { id: 'o2', code: 'valid_bill', label: 'Yes, valid GST bill', deduction_type: 'fixed', deduction_value: 0, is_active: true },
          { id: 'o3', code: 'no_warranty', label: 'Out of warranty', deduction_type: 'fixed', deduction_value: 1500, is_active: true },
        ],
      },
      {
        id: 'q-empty',
        code: 'empty_q',
        category: 'body',
        question_text: 'No options yet',
        is_active: true,
        assessment_options: [],
      },
      {
        id: 'q-inactive',
        code: 'retired_q',
        category: 'body',
        question_text: 'Retired question',
        is_active: false,
        assessment_options: [{ id: 'o4', code: 'a', label: 'A', deduction_type: 'fixed', deduction_value: 500, is_active: true }],
      },
    ]

    const custom = getCustomAssessmentQuestions(dbQuestions)
    expect(custom).toHaveLength(1)
    expect(custom[0].code).toBe('official_warranty')

    const mapped = mapLegacyAnswersToDbCodes({ calls: 'Yes', touch: 'Yes', original: 'Yes', official_warranty: 'no_warranty' })
    expect(mapped.official_warranty).toBe('no_warranty')

    const val = calculateServerValuation({
      variant: { id: 'v1', model_id: 'm1', brand_id: 'b1', base_price: 40000, min_price: 2000 },
      questions: dbQuestions.filter((q) => q.is_active),
      pricingRules: [],
      answers: mapped,
    })
    expect(val.total_deductions).toBe(1500)
    expect(val.final_amount).toBe(38500)
  })

  it('configures robots.txt, vercel.json X-Robots-Tag, cleanUrls, and Turnstile booking wiring', () => {
    const robots = fs.readFileSync(path.resolve(process.cwd(), 'public/robots.txt'), 'utf8')
    expect(robots).toContain('Disallow: /admin/')
    expect(robots).toContain('Disallow: /account/')
    expect(robots).toContain('Disallow: /api/')

    const vercel = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'))
    expect(vercel.cleanUrls).toBe(true)
    expect(JSON.stringify(vercel.headers)).toContain('X-Robots-Tag')
    expect(vercel.rewrites.some((r) => r.source === '/(.*)')).toBe(false)

    const bookingFormSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/sell/BookingForm.jsx'), 'utf8')
    const sellSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/Sell.jsx'), 'utf8')
    expect(bookingFormSrc).toContain('TurnstileWidget')
    expect(bookingFormSrc).toContain('turnstileToken')
    expect(sellSrc).toContain('X-Turnstile-Token')
  })
})
