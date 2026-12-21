import { deviceImages } from './deviceImages.js'

const entries = [
  { id: "iphone-16", brandId: "apple", name: "iPhone 16", popular: true },
  { id: "galaxy-s24", brandId: "samsung", name: "Galaxy S24", popular: true },
  { id: "iphone-15", brandId: "apple", name: "iPhone 15" },
  { id: "pixel-9", brandId: "google", name: "Pixel 9", popular: true },
  { id: "nothing-phone-2", brandId: "nothing", name: "Nothing Phone (2)", popular: true },
  { id: "iphone-17", brandId: "apple", name: "iPhone 17", recent: true },
  { id: "iphone-16-plus", brandId: "apple", name: "iPhone 16 Plus" },
  { id: "iphone-16-pro", brandId: "apple", name: "iPhone 16 Pro", popular: true },
  { id: "iphone-16-pro-max", brandId: "apple", name: "iPhone 16 Pro Max" },
  { id: "iphone-15-plus", brandId: "apple", name: "iPhone 15 Plus" },
  { id: "iphone-15-pro", brandId: "apple", name: "iPhone 15 Pro" },
  { id: "iphone-15-pro-max", brandId: "apple", name: "iPhone 15 Pro Max" },
  { id: "iphone-14", brandId: "apple", name: "iPhone 14" },
  { id: "iphone-14-plus", brandId: "apple", name: "iPhone 14 Plus" },
  { id: "iphone-14-pro", brandId: "apple", name: "iPhone 14 Pro" },
  { id: "iphone-14-pro-max", brandId: "apple", name: "iPhone 14 Pro Max" },
  { id: "iphone-13", brandId: "apple", name: "iPhone 13" },
  { id: "iphone-12", brandId: "apple", name: "iPhone 12" },
  { id: "galaxy-s25-ultra", brandId: "samsung", name: "Galaxy S25 Ultra", recent: true },
  { id: "galaxy-a54-5g", brandId: "samsung", name: "Galaxy A54 5G" },
  { id: "galaxy-m14-5g", brandId: "samsung", name: "Galaxy M14 5G" },
  { id: "galaxy-z-fold5", brandId: "samsung", name: "Galaxy Z Fold5" },
  { id: "galaxy-z-flip5", brandId: "samsung", name: "Galaxy Z Flip5" },
  { id: "oneplus-12", brandId: "oneplus", name: "OnePlus 12" },
  { id: "oneplus-8t", brandId: "oneplus", name: "OnePlus 8T" },
  { id: "oneplus-nord-5", brandId: "oneplus", name: "OnePlus Nord 5", recent: true },
  { id: "oneplus-open", brandId: "oneplus", name: "OnePlus Open" },
  { id: "xiaomi-14", brandId: "xiaomi", name: "Xiaomi 14" },
  { id: "redmi-note-8", brandId: "redmi", name: "Redmi Note 8" },
  { id: "poco-f1", brandId: "poco", name: "POCO F1" },
  { id: "vivo-x100", brandId: "vivo", name: "vivo X100" },
  { id: "oppo-find-x8", brandId: "oppo", name: "OPPO Find X8" },
  { id: "realme-c35", brandId: "realme", name: "realme C35" },
  { id: "moto-g5", brandId: "motorola", name: "Moto G5" },
  { id: "iqoo-15", brandId: "iqoo", name: "iQOO 15", recent: true },
  { id: "nokia-8", brandId: "nokia", name: "Nokia 8" },
  { id: "asus-8z", brandId: "asus", name: "ASUS 8z" },
]

export const models = entries.map(model => {
  const image = deviceImages[model.id]
  return {
    ...model,
    image_url: image?.url ?? null,
    source_image_url: image?.source ?? null,
    image_source: image?.provider ?? null,
    image_alt: model.name,
    image_updated_at: image?.updated ?? null,
  }
})
