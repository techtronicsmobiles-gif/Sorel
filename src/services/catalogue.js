import { useEffect, useState } from 'react'
import { brands as fallbackBrands } from '../data/brands'
import { models as fallbackModels } from '../data/models'
import { variants as fallbackVariants } from '../data/variants'
import { apiRequest } from './api'

export const BASELINE_ASSESSMENT_CODES = new Set([
  'display_condition',
  'touchscreen_working',
  'body_condition',
  'battery_health',
  'camera_working',
  'audio_working',
  'charging_port',
  'buttons_working',
  'connectivity_working',
  'biometrics_working',
  'repair_history',
  'water_damage',
  'accessories',
])

let liveBrands = fallbackBrands
let liveModels = fallbackModels
let liveVariants = fallbackVariants
let liveQuestions = []
let liveFaqs = []
let liveSettings = {}
let hydrated = false
let hydratingPromise = null
let version = 0
const listeners = new Set()

function notify() {
  version += 1
  for (const fn of listeners) fn(version)
}

export function applyCatalogueBootstrap({ brands, models, variants, questions, faqs, settings } = {}) {
  if (Array.isArray(brands) && brands.length > 0) {
    liveBrands = brands.map((b) => ({
      id: b.slug,
      uuid: b.id,
      name: b.name,
      logo: b.logo_url,
    }))
  }
  if (Array.isArray(models) && models.length > 0) {
    liveModels = models.map((m) => ({
      id: m.slug,
      uuid: m.id,
      brandId: m.brands?.slug || m.brand_id,
      name: m.name,
      series: m.series || null,
      popular: Boolean(m.is_popular),
      image_url: m.image_url,
      image_alt: m.name,
    }))
  }
  if (Array.isArray(variants) && variants.length > 0) {
    liveVariants = variants.map((v) => ({
      id: v.sku?.toLowerCase() || v.id,
      uuid: v.id,
      modelId: v.device_models?.slug || v.model_id,
      ram: v.ram_gb ? `${v.ram_gb} GB` : undefined,
      storage: v.storage_gb === 1024 ? '1 TB' : `${v.storage_gb} GB`,
      label: v.label,
      colours: v.colours || [],
      basePrice: Number(v.base_price),
      minPrice: Number(v.min_price || 500),
    }))
  }
  if (Array.isArray(questions)) {
    liveQuestions = questions.map((q) => ({
      ...q,
      assessment_options: (q.assessment_options || [])
        .filter((o) => o.is_active !== false)
        .sort((a, b) => (a.display_order ?? 100) - (b.display_order ?? 100)),
    }))
  }
  if (Array.isArray(faqs)) liveFaqs = faqs
  if (settings && typeof settings === 'object') liveSettings = settings
  hydrated = true
  notify()
}

export async function hydrateCatalogueFromBackend({ force = false } = {}) {
  if (hydrated && !force) {
    return { brands: liveBrands, models: liveModels, variants: liveVariants }
  }
  if (hydratingPromise && !force) return hydratingPromise

  hydratingPromise = (async () => {
    try {
      const boot = await apiRequest('/api/bootstrap', { auth: false })
      if (boot?.brands) {
        applyCatalogueBootstrap(boot)
        return { brands: liveBrands, models: liveModels, variants: liveVariants, locations: boot.locations }
      }
    } catch {
      try {
        const [bRows, mRows, vRows, qRows] = await Promise.all([
          apiRequest('/api/catalogue/brands', { auth: false }),
          apiRequest('/api/catalogue/models', { auth: false }),
          apiRequest('/api/catalogue/variants', { auth: false }),
          apiRequest('/api/assessment/questions', { auth: false }).catch(() => []),
        ])
        applyCatalogueBootstrap({ brands: bRows, models: mRows, variants: vRows, questions: qRows })
      } catch {
        // Keep baseline catalogue when offline
      }
    } finally {
      hydratingPromise = null
    }
    return { brands: liveBrands, models: liveModels, variants: liveVariants }
  })()

  return hydratingPromise
}

export function useCatalogue() {
  const [, setTick] = useState(version)
  useEffect(() => {
    listeners.add(setTick)
    if (!hydrated) void hydrateCatalogueFromBackend()
    return () => {
      listeners.delete(setTick)
    }
  }, [])
  return {
    hydrated,
    brands: liveBrands,
    models: liveModels,
    variants: liveVariants,
    questions: liveQuestions,
    customQuestions: getCustomAssessmentQuestions(),
    faqs: liveFaqs,
    settings: liveSettings,
  }
}

export function getCustomAssessmentQuestions(questions = liveQuestions) {
  return (questions || []).filter(
    (q) =>
      q &&
      q.is_active !== false &&
      !BASELINE_ASSESSMENT_CODES.has(q.code) &&
      Array.isArray(q.assessment_options) &&
      q.assessment_options.length > 0
  )
}

export const getBrands = () => liveBrands
export const getModelsByBrand = (brandId) =>
  liveModels.filter((model) => model.brandId === brandId)
export const searchModels = (query) =>
  liveModels.filter((model) =>
    model.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
export const getVariants = (modelId) =>
  liveVariants.filter((variant) => variant.modelId === modelId)
export const getModel = (id) => liveModels.find((model) => model.id === id)
export const getBrand = (id) => liveBrands.find((brand) => brand.id === id)
export const getPopularModels = () => liveModels.filter((model) => model.popular)
export const getModels = () => liveModels
export const getPublicFaqs = () => liveFaqs
export const getPublicSettings = () => liveSettings
