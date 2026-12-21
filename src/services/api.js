import { getAccessToken } from '../lib/supabase/browser'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '')

export function buildApiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path
  return API_BASE ? `${API_BASE}${path}` : path
}

export async function apiRequest(
  path,
  { method = 'GET', body, headers = {}, timeoutMs = 20_000, auth = true } = {}
) {
  const token = auth ? await getAccessToken() : null
  const finalHeaders = {
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let res
  try {
    res = await fetch(buildApiUrl(path), {
      method,
      headers: finalHeaders,
      signal: controller.signal,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
  } catch (err) {
    clearTimeout(timer)
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out. Please check your internet connection and try again.', { cause: err })
    }
    throw new Error('Unable to reach SOREĽ servers. Please check your connection and try again.', { cause: err })
  }
  clearTimeout(timer)

  const contentType = res.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    if (!res.ok) throw new Error(`Request failed (${res.status})`)
    return res
  }

  const json = await res.json()
  if (!res.ok || json.ok === false) {
    const error = new Error(json.error || `Request failed (${res.status})`)
    error.status = res.status
    error.details = json.details
    throw error
  }
  return json.data
}
