import { brands as fallbackBrands } from '../data/brands'
import { models as fallbackModels } from '../data/models'
import { variants as fallbackVariants } from '../data/variants'
import { apiRequest } from './api'

let liveBrands = fallbackBrands
let liveModels = fallbackModels
let liveVariants = fallbackVariants
let hydrated = false

export async function hydrateCatalogueFromBackend() {
  if (hydrated) return { brands: liveBrands, models: liveModels, variants: liveVariants }
  try {
    const [bRows, mRows, vRows] = await Promise.all([
      apiRequest('/api/catalogue/brands'),
      apiRequest('/api/catalogue/models'),
      apiRequest('/api/catalogue/variants'),
    ])
    if (Array.isArray(bRows) && bRows.length > 0) {
      liveBrands = bRows.map((b) => ({
        id: b.slug,
        uuid: b.id,
        name: b.name,
        logo: b.logo_url,
      }))
    }
    if (Array.isArray(mRows) && mRows.length > 0) {
      liveModels = mRows.map((m) => ({
        id: m.slug,
        uuid: m.id,
        brandId: m.brands?.slug || m.brand_id,
        name: m.name,
        popular: Boolean(m.is_popular),
        image_url: m.image_url,
        image_alt: m.name,
      }))
    }
    if (Array.isArray(vRows) && vRows.length > 0) {
      liveVariants = vRows.map((v) => ({
        id: v.sku?.toLowerCase() || v.id,
        uuid: v.id,
        modelId: v.device_models?.slug || v.model_id,
        ram: v.ram_gb ? `${v.ram_gb} GB` : undefined,
        storage: v.storage_gb === 1024 ? '1 TB' : `${v.storage_gb} GB`,
        colours: v.colours || [],
        basePrice: Number(v.base_price),
      }))
    }
    hydrated = true
  } catch {
    // Keep approved baseline catalogue when backend DB is not configured locally.
  }
  return { brands: liveBrands, models: liveModels, variants: liveVariants }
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
