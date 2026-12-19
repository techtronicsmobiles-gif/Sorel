/**
 * SOREĽ Server-Enforced RBAC & City-Scoped Authorization Logic
 * Shared between Vercel Serverless API handlers and Vitest security tests.
 */

export const ROLE_CODES = {
  SUPER_ADMIN: 'super_admin',
  OPERATIONS_ADMIN: 'operations_admin',
  CITY_MANAGER: 'city_manager',
  PICKUP_AGENT: 'pickup_agent',
  INSPECTION_AGENT: 'inspection_agent',
  FINANCE_ADMIN: 'finance_admin',
  SUPPORT_EXECUTIVE: 'support_executive',
  READONLY_ANALYST: 'readonly_analyst',
}

export const GLOBAL_SCOPE_ROLES = new Set([
  ROLE_CODES.SUPER_ADMIN,
  ROLE_CODES.OPERATIONS_ADMIN,
  ROLE_CODES.FINANCE_ADMIN,
  ROLE_CODES.SUPPORT_EXECUTIVE,
  ROLE_CODES.READONLY_ANALYST,
])

export function hasPermissionInSet(roles = [], permissions = [], requiredPermission) {
  if (roles.includes(ROLE_CODES.SUPER_ADMIN)) return true
  if (permissions.includes('*')) return true
  if (!requiredPermission) return roles.length > 0
  if (Array.isArray(requiredPermission)) {
    return requiredPermission.some((p) => permissions.includes(p))
  }
  return permissions.includes(requiredPermission)
}

export function canAccessLocationScope({
  roles = [],
  cityAssignments = [],
  districtId = null,
  cityId = null,
}) {
  if (roles.some((r) => GLOBAL_SCOPE_ROLES.has(r))) return true
  if (!districtId && !cityId) return false
  return cityAssignments.some((a) => {
    if (a.city_id && cityId && a.city_id === cityId) return true
    if (!a.city_id && a.district_id && districtId && a.district_id === districtId) return true
    return false
  })
}
