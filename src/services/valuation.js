import {
  demoBasePrices,
  demoModelPrices,
  demoStorageAdditions,
} from '../data/demoPricing'
import { getAssessmentQuestions } from '../data/assessmentQuestions'
import { apiRequest } from './api'

export const money = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value)

export function calculateEstimate(model, variant, answers) {
  const storage =
    parseInt(variant.storage) * (/TB/i.test(variant.storage) ? 1024 : 1)
  const base =
    variant.basePrice ??
    (demoModelPrices[model.id] ??
      demoBasePrices[model.brandId] ??
      demoBasePrices.default) + (demoStorageAdditions[storage] ?? 0)
  let remaining = base
  const deductions = getAssessmentQuestions(model, answers).map((group) => {
    const percent = group.questions.reduce(
      (sum, q) => sum + (q.deductions[q.choices.indexOf(answers[q.id])] ?? 0),
      0,
    )
    const amount = Math.min(remaining, Math.round((base * percent) / 100))
    remaining -= amount
    return { label: group.title, amount }
  })
  return { base, deductions, total: remaining }
}

/**
 * Trusted server-side valuation & quotation snapshot creation.
 * Always use this when persisting a booking to the database.
 */
export async function requestServerQuotation({ modelUuid, variantUuid, answers }) {
  return apiRequest('/api/quotations', {
    method: 'POST',
    body: {
      modelId: modelUuid,
      variantId: variantUuid,
      answers,
    },
  })
}
