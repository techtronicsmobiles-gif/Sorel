/**
 * SOREĽ Trusted Server-Side Pricing Engine
 *
 * All monetary calculations are performed in integer paise (1 INR = 100 paise)
 * to eliminate IEEE-754 floating-point drift. Never trust browser-submitted prices.
 */

export function toPaise(amount) {
  const num = Number(amount)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.round(num * 100)
}

export function fromPaise(paise) {
  return Number((Math.round(paise) / 100).toFixed(2))
}

export function formatINR(amount) {
  const num = Number(amount || 0)
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(num)
}

/**
 * Computes a server-verified valuation from database variant, active pricing rules,
 * assessment questions/options, and submitted answer codes.
 *
 * @param {object} params
 * @param {object} params.variant - { id, model_id, brand_id, base_price, min_price }
 * @param {Array}  params.questions - assessment_questions joined with assessment_options
 * @param {Array}  params.pricingRules - active pricing_rules for the active pricing_version
 * @param {object} params.answers - map of { [questionCode]: optionCode }
 */
export function calculateServerValuation({
  variant,
  questions = [],
  pricingRules = [],
  answers = {},
}) {
  if (!variant || variant.base_price == null) {
    throw new Error('Valid device variant with base_price is required for valuation.')
  }

  // 1. Check for an active base_override rule (variant > model > brand specificity)
  const baseOverride = pricingRules
    .filter((r) => r.is_active !== false && r.rule_type === 'base_override')
    .filter(
      (r) =>
        (r.variant_id && r.variant_id === variant.id) ||
        (!r.variant_id && r.model_id && r.model_id === variant.model_id) ||
        (!r.variant_id && !r.model_id && r.brand_id && r.brand_id === variant.brand_id)
    )
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100))[0]

  const basePaise = baseOverride
    ? toPaise(baseOverride.adjustment_value)
    : toPaise(variant.base_price)

  const minPaise = toPaise(variant.min_price ?? 500)

  let totalDeductionPaise = 0
  let totalAdditionPaise = 0
  const items = []

  // 2. Evaluate each assessment question against the customer/inspector answer
  for (const question of questions) {
    const selectedCode = answers[question.code]
    if (!selectedCode) continue

    const options = question.assessment_options || question.options || []
    const option = options.find((opt) => opt.code === selectedCode)
    if (!option) continue

    // Check if an active pricing_rule overrides this option's default deduction
    const matchingRule = pricingRules
      .filter((r) => r.is_active !== false && r.rule_type !== 'base_override')
      .filter((r) => {
        const matchesOption = r.option_id === option.id
        const matchesScope =
          (!r.variant_id || r.variant_id === variant.id) &&
          (!r.model_id || r.model_id === variant.model_id) &&
          (!r.brand_id || r.brand_id === variant.brand_id)
        return matchesOption && matchesScope
      })
      .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100))[0]

    const adjustmentType = matchingRule
      ? matchingRule.adjustment_type
      : option.deduction_type || 'percentage'

    const rawValue = matchingRule
      ? Number(matchingRule.adjustment_value)
      : Number(option.deduction_value || 0)

    const isBonus = matchingRule?.rule_type === 'accessory_bonus'

    const deltaPaise =
      adjustmentType === 'percentage'
        ? Math.round((basePaise * Math.abs(rawValue)) / 100)
        : toPaise(Math.abs(rawValue))

    if (deltaPaise === 0) continue

    if (isBonus) {
      totalAdditionPaise += deltaPaise
      items.push({
        question_id: question.id,
        option_id: option.id,
        rule_id: matchingRule?.id ?? null,
        label: `${question.question_text}: ${option.label}`,
        category: question.category,
        adjustment_type: adjustmentType,
        adjustment_amount: fromPaise(deltaPaise),
      })
    } else {
      totalDeductionPaise += deltaPaise
      items.push({
        question_id: question.id,
        option_id: option.id,
        rule_id: matchingRule?.id ?? null,
        label: `${question.question_text}: ${option.label}`,
        category: question.category,
        adjustment_type: adjustmentType,
        adjustment_amount: -fromPaise(deltaPaise),
      })
    }
  }

  // Round final valuation to nearest 50 INR (5000 paise) while enforcing floor price
  const rawFinalPaise = basePaise - totalDeductionPaise + totalAdditionPaise
  const flooredPaise = Math.max(minPaise, rawFinalPaise)
  const roundedPaise = Math.round(flooredPaise / 5000) * 5000
  const finalPaise = Math.max(minPaise, roundedPaise)

  return {
    base_price: fromPaise(basePaise),
    total_deductions: fromPaise(totalDeductionPaise),
    total_additions: fromPaise(totalAdditionPaise),
    final_amount: fromPaise(finalPaise),
    currency: 'INR',
    items,
  }
}

export function generateQuoteReference() {
  const now = new Date()
  const y = String(now.getUTCFullYear()).slice(-2)
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase()
  return `SRQ-${y}${m}${d}-${rand}`
}

export function generateOrderReference() {
  const now = new Date()
  const y = String(now.getUTCFullYear()).slice(-2)
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase()
  return `SRL-${y}${m}${d}-${rand}`
}
