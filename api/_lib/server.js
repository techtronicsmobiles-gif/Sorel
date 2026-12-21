import { createClient } from '@supabase/supabase-js'
import { ROLE_CODES, hasPermissionInSet } from '../../src/lib/rbac.js'
import { redactSensitiveFields } from '../../src/lib/security.js'
import { getServerSupabaseConfig, loadEnv, validateServerEnv } from './env.js'
import { enforceRateLimit } from './rate-limit.js'

loadEnv()

let cachedAdmin = null
let cachedKeyFingerprint = ''

export const DEFAULT_MAX_BODY_BYTES = 1 * 1024 * 1024 // 1 MB default JSON body cap
export const MEDIA_MAX_BODY_BYTES = 8 * 1024 * 1024 // 8 MB for base64 5 MB image uploads

export class PayloadTooLargeError extends Error {
  constructor(maxBytes) {
    super(`Request body exceeds limit of ${Math.round(maxBytes / (1024 * 1024))} MB.`)
    this.statusCode = 413
  }
}

export function getSupabaseUrl() {
  return getServerSupabaseConfig().url
}

export function isServerSupabaseConfigured() {
  const { url, secretKey } = getServerSupabaseConfig()
  return Boolean(url && secretKey && !secretKey.startsWith('sb_publishable_'))
}

export function getAdminClient() {
  const { url, secretKey } = getServerSupabaseConfig()
  if (!url || !secretKey || secretKey.startsWith('sb_publishable_')) return null
  const fp = `${url}:${secretKey.length}`
  if (!cachedAdmin || cachedKeyFingerprint !== fp) {
    cachedAdmin = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    cachedKeyFingerprint = fp
  }
  return cachedAdmin
}

export function getConfigErrors() {
  return validateServerEnv()
}

export function logServerEvent(level, event, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    service: 'sorel-api',
    event,
    ...redactSensitiveFields(meta),
  }
  if (level === 'error') console.error(JSON.stringify(entry))
  else if (level === 'warn') console.warn(JSON.stringify(entry))
  else console.log(JSON.stringify(entry))
}

export function applySecurityAndCorsHeaders(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')

  const origin = req.headers?.origin
  if (!origin) return { originAllowed: true }

  const configured = (process.env.ALLOWED_ORIGINS || process.env.VITE_SITE_ORIGIN || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)

  const hostOriginHttp = req.headers?.host ? `http://${req.headers.host}` : ''
  const hostOriginHttps = req.headers?.host ? `https://${req.headers.host}` : ''
  const normalizedOrigin = String(origin).replace(/\/+$/, '')

  const isLocalDev =
    process.env.NODE_ENV !== 'production' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalizedOrigin)

  const allowed =
    normalizedOrigin === hostOriginHttp ||
    normalizedOrigin === hostOriginHttps ||
    configured.includes(normalizedOrigin) ||
    isLocalDev

  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', normalizedOrigin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS')
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, X-Idempotency-Key, X-Turnstile-Token'
    )
    res.setHeader('Access-Control-Max-Age', '600')
  }
  return { originAllowed: allowed }
}

export function sendJson(res, status, payload, extraHeaders = {}) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  // Default to private non-cacheable responses so authenticated or personal data
  // can never leak into a shared CDN cache. Public routes explicitly override this.
  if (!extraHeaders['Cache-Control'] && !extraHeaders['cache-control']) {
    res.setHeader('Cache-Control', 'no-store, private')
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v)
  }
  res.end(JSON.stringify(payload))
}

export function ok(res, data, status = 200, headers = {}) {
  return sendJson(res, status, { ok: true, data }, headers)
}

export function fail(res, message, status = 400, details = undefined, headers = {}) {
  return sendJson(
    res,
    status,
    { ok: false, error: message, ...(details ? { details } : {}) },
    headers
  )
}

export async function applyRateLimit(res, admin, identifier, options) {
  const result = await enforceRateLimit(admin, identifier, options)
  res.setHeader('X-RateLimit-Remaining', String(result.remaining))
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSeconds || 60))
    fail(
      res,
      'Too many requests. Please wait a moment and try again.',
      429,
      { retryAfterSeconds: result.retryAfterSeconds || 60 }
    )
    return false
  }
  return true
}

export async function readRawBody(req, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
      throw new PayloadTooLargeError(maxBytes)
    }
    return req.body
  }
  if (req.body && typeof req.body === 'object') {
    const str = JSON.stringify(req.body)
    if (Buffer.byteLength(str, 'utf8') > maxBytes) {
      throw new PayloadTooLargeError(maxBytes)
    }
    return str
  }
  return new Promise((resolve, reject) => {
    const chunks = []
    let totalBytes = 0
    req.on('data', (c) => {
      totalBytes += c.length
      if (totalBytes > maxBytes) {
        req.destroy?.()
        reject(new PayloadTooLargeError(maxBytes))
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export async function readJsonBody(req, maxBytes = DEFAULT_MAX_BODY_BYTES) {
  if (req.body && typeof req.body === 'object') {
    const str = JSON.stringify(req.body)
    if (Buffer.byteLength(str, 'utf8') > maxBytes) {
      throw new PayloadTooLargeError(maxBytes)
    }
    return req.body
  }
  const raw = await readRawBody(req, maxBytes)
  if (!raw) return {}
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export async function getActorFromRequest(req) {
  const admin = getAdminClient()
  if (!admin) {
    return { configured: false, user: null, profile: null, roles: [], permissions: [], cityAssignments: [] }
  }

  const authHeader = req.headers.authorization || req.headers.Authorization || ''
  const token = String(authHeader).startsWith('Bearer ') ? String(authHeader).slice(7).trim() : ''
  if (!token) {
    return { configured: true, user: null, profile: null, roles: [], permissions: [], cityAssignments: [] }
  }

  const { data: { user }, error } = await admin.auth.getUser(token)
  if (error || !user) {
    return { configured: true, user: null, profile: null, roles: [], permissions: [], cityAssignments: [] }
  }

  const [{ data: profile }, { data: userRoles }, { data: cityAssignments }] = await Promise.all([
    admin.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    admin
      .from('user_roles')
      .select('role_id, roles(code, name, requires_mfa, role_permissions(permissions(code)))')
      .eq('user_id', user.id)
      .eq('is_active', true),
    admin.from('user_city_assignments').select('district_id, city_id').eq('user_id', user.id),
  ])

  const roles = []
  const permSet = new Set()
  for (const ur of userRoles || []) {
    if (!ur.roles) continue
    roles.push(ur.roles.code)
    if (ur.roles.code === ROLE_CODES.SUPER_ADMIN) permSet.add('*')
    for (const rp of ur.roles.role_permissions || []) {
      if (rp.permissions?.code) permSet.add(rp.permissions.code)
    }
  }

  return {
    configured: true,
    user,
    profile,
    roles,
    permissions: Array.from(permSet),
    cityAssignments: cityAssignments || [],
  }
}

export async function requireAdmin(req, res) {
  const actor = await getActorFromRequest(req)
  if (!actor.configured) {
    fail(res, 'Database is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY.', 503)
    return null
  }
  if (!actor.user) {
    fail(res, 'Authentication required.', 401)
    return null
  }
  const isAdmin =
    actor.profile?.is_active &&
    actor.profile?.user_type === 'employee' &&
    actor.roles.includes(ROLE_CODES.SUPER_ADMIN)
  if (!isAdmin) {
    fail(res, 'Forbidden: Admin access required.', 403)
    return null
  }
  return actor
}

export async function requireEmployee(req, res, requiredPermission) {
  const actor = await getActorFromRequest(req)
  if (!actor.configured) {
    fail(res, 'Database is not configured. Set SUPABASE_URL and SUPABASE_SECRET_KEY.', 503)
    return null
  }
  if (!actor.user) {
    fail(res, 'Authentication required.', 401)
    return null
  }
  if (!actor.profile || actor.profile.user_type !== 'employee' || !actor.profile.is_active) {
    fail(res, 'Forbidden: Employee privileges required.', 403)
    return null
  }
  if (!hasPermissionInSet(actor.roles, actor.permissions, requiredPermission)) {
    fail(
      res,
      `Forbidden: Missing permission (${Array.isArray(requiredPermission) ? requiredPermission.join(' or ') : requiredPermission}).`,
      403
    )
    return null
  }
  return actor
}

export async function recordAudit(entry) {
  try {
    const admin = getAdminClient()
    if (!admin) return
    await admin.from('audit_logs').insert({
      actor_id: entry.actorId || null,
      actor_role: entry.actorRole || null,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ? String(entry.entityId) : null,
      before_state: entry.beforeState || null,
      after_state: entry.afterState || null,
      ip_address: entry.ipAddress || null,
    })
  } catch (err) {
    logServerEvent('error', 'audit_log_write_failed', { message: err?.message })
  }
}

export async function enqueueNotification({ userId, title, body, metadata = {} }) {
  try {
    const admin = getAdminClient()
    if (!admin || !userId) return
    await admin.from('notifications').insert({
      user_id: userId,
      channel: 'in_app',
      title,
      body,
      metadata,
      status: 'queued',
    })
  } catch (err) {
    logServerEvent('error', 'notification_enqueue_failed', { message: err?.message })
  }
}

export function getIstTodayString() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}
