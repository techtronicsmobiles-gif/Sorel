import { createClient } from '@supabase/supabase-js'
import { ROLE_CODES, hasPermissionInSet } from '../../src/lib/rbac.js'
import { getServerSupabaseConfig, loadEnv, validateServerEnv } from './env.js'

loadEnv()

let cachedAdmin = null
let cachedKeyFingerprint = ''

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

export function sendJson(res, status, payload, extraHeaders = {}) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v)
  }
  res.end(JSON.stringify(payload))
}

export function ok(res, data, status = 200, headers = {}) {
  return sendJson(res, status, { ok: true, data }, headers)
}

export function fail(res, message, status = 400, details = undefined) {
  return sendJson(res, status, { ok: false, error: message, ...(details ? { details } : {}) })
}

export async function readRawBody(req) {
  if (typeof req.body === 'string') return req.body
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body)
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  const raw = await readRawBody(req)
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
    console.error('[SOREĽ Audit]', err?.message)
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
    console.error('[SOREĽ Notification]', err?.message)
  }
}
