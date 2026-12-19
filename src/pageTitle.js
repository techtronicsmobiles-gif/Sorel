import { getBrand, getModel } from './services/catalogue'

const titles = {
  '': 'Sell your phone in Tamil Nadu',
  sell: 'Sell your phone',
  track: 'Track your order',
  booking: 'Booking confirmation',
  login: 'Sign in',
  account: 'Your account',
  contact: 'Contact and pickup support',
  admin: 'Demo administration',
  'image-credits': 'Image credits',
}
export function pageTitle(pathname) {
  const [section, item, modelId, step] = pathname.slice(1).split('/')
  if (section === 'sell' && item) {
    const brand = getBrand(item)
    if (!brand) return 'Device unavailable'
    if (!modelId) return 'Select a ' + brand.name + ' model'
    const model = getModel(modelId)
    if (model?.brandId !== brand.id) return 'Device unavailable'
    const label = { estimate: 'Price estimate', pickup: 'Pickup details' }[step] || (step ? 'Condition assessment' : 'Select variant')
    return label + ' · ' + model.name
  }
  if (section === 'account' && item) {
    return { orders: 'My orders', profile: 'Profile', addresses: 'Saved addresses', payments: 'Payment history', support: 'Account support' }[item] || 'Account page unavailable'
  }
  return titles[section] || 'Page not found'
}
