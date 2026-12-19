import { brands } from '../data/brands'
import { models } from '../data/models'
import { variants } from '../data/variants'

export const getBrands = () => brands
export const getModelsByBrand = (brandId) =>
  models.filter((model) => model.brandId === brandId)
export const searchModels = (query) =>
  models.filter((model) =>
    model.name.toLowerCase().includes(query.trim().toLowerCase()),
  )
export const getVariants = (modelId) =>
  variants.filter((variant) => variant.modelId === modelId)
export const getModel = (id) => models.find((model) => model.id === id)
export const getBrand = (id) => brands.find((brand) => brand.id === id)
export const getPopularModels = () => models.filter((model) => model.popular)
export const getModels = () => models
