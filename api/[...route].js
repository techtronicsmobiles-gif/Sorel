import { handlePublicAndCustomerRoutes } from './_lib/customer-routes.js'
import { handleAdminRoutes } from './_lib/admin-routes.js'
import {
  applySecurityAndCorsHeaders,
  fail,
  logServerEvent,
  PayloadTooLargeError,
  sendJson,
} from './_lib/server.js'

export default async function handler(req, res) {
  const startedAt = Date.now()
  const { originAllowed } = applySecurityAndCorsHeaders(req, res)

  if (req.method === 'OPTIONS') {
    if (!originAllowed) {
      return fail(res, 'Origin not allowed.', 403)
    }
    res.statusCode = 204
    res.end()
    return
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const pathname = url.pathname

  try {
    if (req.method === 'GET' && (pathname === '/' || pathname === '/health')) {
      const environment = ['production', 'development', 'test'].includes(process.env.NODE_ENV)
        ? process.env.NODE_ENV
        : 'development'
      return sendJson(res, 200, {
        ok: true,
        service: 'SOREĽ API',
        status: 'operational',
        environment,
        version: '1.0.0',
        health: '/health',
      })
    }
    if (req.method === 'GET' && pathname === '/health/ready') {
      return await handlePublicAndCustomerRoutes(req, res, '/api/health', url.searchParams)
    }
    if (pathname.startsWith('/api/admin/')) {
      const handled = await handleAdminRoutes(req, res, pathname, url.searchParams)
      if (handled !== false) return
    } else {
      const handled = await handlePublicAndCustomerRoutes(req, res, pathname, url.searchParams)
      if (handled !== false) return
    }

    return fail(res, `Route not found: ${req.method} ${pathname}`, 404)
  } catch (err) {
    if (err instanceof PayloadTooLargeError || err?.statusCode === 413) {
      return fail(res, err.message, 413)
    }
    logServerEvent('error', 'unhandled_api_error', {
      method: req.method,
      pathname,
      durationMs: Date.now() - startedAt,
      message: err?.message || 'Unknown error',
    })
    if (!res.headersSent) {
      return fail(res, 'Internal server error.', 500)
    }
  }
}
