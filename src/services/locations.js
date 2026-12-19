import { apiRequest } from './api'

export async function fetchServiceableLocations() {
  return apiRequest('/api/locations/serviceable')
}

export async function checkPincodeServiceability(pincode) {
  return apiRequest(`/api/locations/serviceable?pincode=${encodeURIComponent(pincode)}`)
}
