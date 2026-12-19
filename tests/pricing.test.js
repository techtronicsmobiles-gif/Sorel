import { describe, it, expect } from 'vitest'
import { calculateServerValuation, toPaise, fromPaise } from '@/lib/pricing'

const sampleQuestions = [
  {
    id: 'q-display',
    code: 'display_condition',
    category: 'display',
    question_text: 'Display condition',
    assessment_options: [
      { id: 'opt-flawless', code: 'flawless', label: 'Flawless', deduction_type: 'percentage', deduction_value: 0 },
      { id: 'opt-cracked', code: 'cracked_glass', label: 'Cracked Glass', deduction_type: 'percentage', deduction_value: 20 },
    ],
  },
  {
    id: 'q-acc',
    code: 'accessories',
    category: 'accessories',
    question_text: 'Accessories',
    assessment_options: [
      { id: 'opt-none', code: 'none', label: 'Phone Only', deduction_type: 'fixed', deduction_value: 1000 },
      { id: 'opt-both', code: 'box_and_charger', label: 'Box + Charger', deduction_type: 'fixed', deduction_value: 0 },
    ],
  },
]

describe('SOREĽ Server-Side Pricing Engine', () => {
  it('converts INR to integer paise cleanly without floating-point drift', () => {
    expect(toPaise(32000.55)).toBe(3200055)
    expect(fromPaise(3200055)).toBe(32000.55)
  })

  it('returns base price when device is in flawless condition with accessories', () => {
    const res = calculateServerValuation({
      variant: { id: 'v1', model_id: 'm1', brand_id: 'b1', base_price: 32000, min_price: 2000 },
      questions: sampleQuestions,
      pricingRules: [],
      answers: { display_condition: 'flawless', accessories: 'box_and_charger' },
    })
    expect(res.base_price).toBe(32000)
    expect(res.total_deductions).toBe(0)
    expect(res.final_amount).toBe(32000)
    expect(res.items).toHaveLength(0)
  })

  it('applies percentage and fixed deductions accurately', () => {
    const res = calculateServerValuation({
      variant: { id: 'v1', model_id: 'm1', brand_id: 'b1', base_price: 30000, min_price: 2000 },
      questions: sampleQuestions,
      pricingRules: [],
      answers: { display_condition: 'cracked_glass', accessories: 'none' },
    })
    // 20% of 30000 = 6000 + 1000 fixed = 7000 deduction => 23000
    expect(res.total_deductions).toBe(7000)
    expect(res.final_amount).toBe(23000)
    expect(res.items).toHaveLength(2)
  })

  it('honors variant base_override pricing rules and enforces min_price floor', () => {
    const res = calculateServerValuation({
      variant: { id: 'v1', model_id: 'm1', brand_id: 'b1', base_price: 30000, min_price: 2500 },
      questions: sampleQuestions,
      pricingRules: [
        {
          id: 'rule-base',
          variant_id: 'v1',
          rule_type: 'base_override',
          adjustment_type: 'fixed',
          adjustment_value: 3000,
          priority: 10,
          is_active: true,
        },
      ],
      answers: { display_condition: 'cracked_glass', accessories: 'none' },
    })
    // 3000 - 600 - 1000 = 1400, clamped to floor 2500
    expect(res.base_price).toBe(3000)
    expect(res.final_amount).toBe(2500)
  })
})
