import fs from 'fs'
import path from 'path'
import { execSync } from 'child_process'
import { describe, it, expect } from 'vitest'

// Core SOREĽ design system, stylesheets, branding, and static visual primitives
// remain byte-for-byte identical to the approved design baseline commit ee36d1a.
const FROZEN_VISUAL_DESIGN_FILES = [
  'index.html',
  'src/index.css',
  'src/App.css',
  'src/components/Brand.jsx',
  'src/components/UI.jsx',
  'src/pages/ImageCredits.jsx',
  'src/features/sell/evaluation.css',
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

describe('SOREĽ Brand & Customer Design Preservation + No Demo Fallbacks', () => {
  it('preserves approved SOREĽ stylesheets, brand logo, and UI primitives byte-for-byte against ee36d1a', () => {
    const diffOutput = execSync(
      `git diff --name-only ee36d1a -- ${FROZEN_VISUAL_DESIGN_FILES.join(' ')}`,
      { encoding: 'utf8' }
    ).trim()
    expect(diffOutput).toBe('')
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
