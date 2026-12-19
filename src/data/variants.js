const appleCapacities = {
  'iphone-17': [256, 512],
  'iphone-16': [128, 256, 512],
  'iphone-16-plus': [128, 256, 512],
  'iphone-16-pro': [128, 256, 512, 1024],
  'iphone-16-pro-max': [256, 512, 1024],
  'iphone-15': [128, 256, 512],
  'iphone-15-plus': [128, 256, 512],
  'iphone-15-pro': [128, 256, 512, 1024],
  'iphone-15-pro-max': [256, 512, 1024],
  'iphone-14': [128, 256, 512],
  'iphone-14-plus': [128, 256, 512],
  'iphone-14-pro': [128, 256, 512, 1024],
  'iphone-14-pro-max': [128, 256, 512, 1024],
  'iphone-13': [128, 256, 512],
  'iphone-12': [64, 128, 256],
}

const appleColours = {
  'iphone-17': ['Black', 'White', 'Mist Blue', 'Sage', 'Lavender'],
  'iphone-16': ['Black', 'White', 'Pink', 'Teal', 'Ultramarine'],
  'iphone-16-pro': ['Black Titanium', 'White Titanium', 'Natural Titanium', 'Desert Titanium'],
  'iphone-15': ['Black', 'Blue', 'Green', 'Yellow', 'Pink'],
  'iphone-15-pro': ['Black Titanium', 'White Titanium', 'Blue Titanium', 'Natural Titanium'],
  'iphone-14': ['Midnight', 'Starlight', 'Blue', 'Purple', 'Yellow', '(PRODUCT)RED'],
  'iphone-14-pro': ['Space Black', 'Silver', 'Gold', 'Deep Purple'],
  'iphone-13': ['Midnight', 'Starlight', 'Blue', 'Pink', 'Green', '(PRODUCT)RED'],
  'iphone-12': ['Black', 'White', 'Green', 'Blue', 'Purple', '(PRODUCT)RED'],
}

// Each pair is an available RAM and internal-storage configuration, in GB.
const androidConfigurations = {
  'galaxy-s25-ultra': [[12, 256], [12, 512], [12, 1024]],
  'galaxy-s24': [[8, 256], [8, 512]],
  'galaxy-a54-5g': [[8, 128], [8, 256]],
  'galaxy-m14-5g': [[4, 128], [6, 128]],
  'galaxy-z-flip5': [[8, 256], [8, 512]],
  'galaxy-z-fold5': [[12, 256], [12, 512], [12, 1024]],
  'oneplus-12': [[12, 256], [16, 512]],
  'oneplus-8t': [[8, 128], [12, 256]],
  'oneplus-nord-5': [[8, 256], [12, 256], [12, 512]],
  'oneplus-open': [[16, 512]],
  'xiaomi-14': [[12, 512]],
  'redmi-note-8': [[4, 64], [6, 128]],
  'poco-f1': [[6, 64], [6, 128], [8, 256]],
  'vivo-x100': [[12, 256], [16, 512]],
  'oppo-find-x8': [[12, 256], [16, 512]],
  'realme-c35': [[4, 64], [4, 128]],
  'moto-g5': [[3, 16]],
  'pixel-9': [[12, 256]],
  'nothing-phone-2': [[8, 128], [12, 256], [12, 512]],
  'iqoo-15': [[12, 256], [16, 512]],
  'nokia-8': [[4, 64]],
  'asus-8z': [[8, 128]],
}

const storageLabel = size => size === 1024 ? '1 TB' : size + ' GB'

export const variants = [
  ...Object.entries(appleCapacities).flatMap(([modelId, sizes]) =>
    sizes.map(size => ({
      id: modelId + '-' + size,
      modelId,
      storage: storageLabel(size),
      colours: appleColours[modelId.replace(/-plus$|-max$/, '')],
    })),
  ),
  ...Object.entries(androidConfigurations).flatMap(([modelId, configurations]) =>
    configurations.map(([ram, size]) => ({
      id: modelId + '-' + ram + '-' + size,
      modelId,
      ram: ram + ' GB',
      storage: storageLabel(size),
    })),
  ),
]
