import { useEffect, useState } from 'react'
import { serviceAreas } from '../data/serviceAreas'
import { apiRequest } from './api'

let liveLocationData = null
let locVersion = 0
const listeners = new Set()

function notify() {
  locVersion += 1
  for (const fn of listeners) fn(locVersion)
}

export async function fetchServiceableLocations({ date, cityId } = {}) {
  const qs = new URLSearchParams()
  if (date) qs.set('date', date)
  if (cityId) qs.set('cityId', cityId)
  const suffix = qs.toString() ? `?${qs}` : ''
  return apiRequest(`/api/locations/serviceable${suffix}`, { auth: false })
}

export async function checkPincodeServiceability(pincode) {
  return apiRequest(`/api/locations/serviceable?pincode=${encodeURIComponent(pincode)}`, { auth: false })
}

export function applyLocationsBootstrap(data) {
  if (!data || !Array.isArray(data.districts) || data.districts.length === 0) return data
  liveLocationData = data

  const rebuilt = data.districts
    .map((d) => {
      const districtCities = (data.cities || []).filter((c) => c.district_id === d.id)
      const districtPins = (data.pincodes || [])
        .filter((p) => p.district_id === d.id)
        .map((p) => p.code)
      return {
        id: d.id,
        district: d.name,
        city: districtCities[0]?.name || d.name,
        cities: districtCities.map((c) => c.name),
        pincodes: districtPins,
      }
    })
    .filter((a) => a.pincodes.length > 0)

  if (rebuilt.length > 0) {
    serviceAreas.splice(0, serviceAreas.length, ...rebuilt)
  }
  notify()
  return data
}

export async function hydrateServiceAreasFromBackend({ force = false } = {}) {
  if (liveLocationData && !force) return liveLocationData
  try {
    const data = await fetchServiceableLocations()
    return applyLocationsBootstrap(data)
  } catch {
    return null
  }
}

export function useServiceAreas() {
  const [, setTick] = useState(locVersion)
  useEffect(() => {
    listeners.add(setTick)
    if (!liveLocationData) void hydrateServiceAreasFromBackend()
    return () => {
      listeners.delete(setTick)
    }
  }, [])
  return {
    loaded: Boolean(liveLocationData),
    data: liveLocationData,
    districts: liveLocationData?.districts || [],
    cities: liveLocationData?.cities || [],
    pincodes: liveLocationData?.pincodes || [],
    slots: liveLocationData?.slots || [],
    serviceAreas,
  }
}

export const getLiveLocations = () => liveLocationData
