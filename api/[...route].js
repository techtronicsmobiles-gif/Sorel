import { handlePublicAndCustomerRoutes } from './_lib/customer-routes.js'
import { handleAdminRoutes } from './_lib/admin-routes.js'
import { fail } from './_lib/server.js'

export default async function handler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const pathname = url.pathname

  if (pathname.startsWith('/api/admin/')) {
    const handled = await handleAdminRoutes(req, res, pathname, url.searchParams)
    if (handled !== false) return
  } else {
    const handled = await handlePublicAndCustomerRoutes(req, res, pathname, url.searchParams)
    if (handled !== false) return
  }

  return fail(res, `Route not found: ${req.method} ${pathname}`, 404)
}
