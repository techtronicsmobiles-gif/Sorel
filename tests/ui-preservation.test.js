import fs from 'fs'
import path from 'path'
import { execSync } from 'child_process'
import { describe, it, expect } from 'vitest'

// Core SOREĽ logo/brand identity and attribution pages stay intact against ee36d1a,
// while mobile UX, accessibility, and SEO polish preserve exact SOREĽ design tokens.
const FROZEN_BRAND_FILES = [
  'src/components/Brand.jsx',
  'src/pages/ImageCredits.jsx',
]

const CUSTOMER_PAGE_FILES = [
  'src/pages/Home.jsx',
  'src/pages/Sell.jsx',
  'src/pages/Orders.jsx',
  'src/pages/Account.jsx',
  'src/pages/Contact.jsx',
  'src/features/sell/Assessment.jsx',
  'src/features/sell/BookingForm.jsx',
  'src/features/sell/Estimate.jsx',
]

describe('SOREĽ Brand Identity Preservation & No Demo Fallbacks', () => {
  it('preserves Brand component and ImageCredits against ee36d1a and retains SOREĽ color/font tokens', () => {
    const diffOutput = execSync(
      `git diff --name-only ee36d1a -- ${FROZEN_BRAND_FILES.join(' ')}`,
      { encoding: 'utf8' }
    ).trim()
    expect(diffOutput).toBe('')

    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8')
    expect(indexCss).toContain('--green: #00684f')
    expect(indexCss).toContain('--deep: #073b31')
    expect(indexCss).toContain('Inter Variable')
  })

  it('contains no hardcoded demo OTP (246810) or fake local demo-booking claims in customer pages', () => {
    for (const rel of CUSTOMER_PAGE_FILES) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8')
      expect(content, `${rel} must not contain hardcoded OTP 246810`).not.toContain('246810')
      expect(content.toLowerCase(), `${rel} must not claim demo booking`).not.toContain('save demo booking')
      expect(content.toLowerCase(), `${rel} must not display demo booking confirmed`).not.toContain('demo booking confirmed')
    }
  })

  it('preserves the exact SOREĽ accented brand spelling', () => {
    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8')
    const seedSql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/seed.sql'), 'utf8')
    expect(envExample).toContain('VITE_BRAND_NAME=SOREĽ')
    expect(seedSql).toContain('SOREĽ')
  })
})
