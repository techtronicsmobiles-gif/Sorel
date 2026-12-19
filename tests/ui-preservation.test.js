import { execSync } from 'child_process'
import { describe, it, expect } from 'vitest'

const FROZEN_CUSTOMER_UI_FILES = [
  'index.html',
  'src/index.css',
  'src/App.css',
  'src/components/Layout.jsx',
  'src/components/Brand.jsx',
  'src/components/UI.jsx',
  'src/pages/Home.jsx',
  'src/pages/Sell.jsx',
  'src/pages/Orders.jsx',
  'src/pages/Account.jsx',
  'src/pages/Contact.jsx',
  'src/pages/ImageCredits.jsx',
  'src/features/sell/Assessment.jsx',
  'src/features/sell/BookingForm.jsx',
  'src/features/sell/Estimate.jsx',
  'src/features/sell/evaluation.css',
]

describe('Strict Customer UI Preservation Baseline', () => {
  it('leaves every approved customer UI page, component, and stylesheet byte-for-byte identical to ee36d1a', () => {
    const diffOutput = execSync(
      `git diff --name-only ee36d1a -- ${FROZEN_CUSTOMER_UI_FILES.join(' ')}`,
      { encoding: 'utf8' }
    ).trim()
    expect(diffOutput).toBe('')
  })
})
