import http from 'http'
import serve from 'serve-handler'
import { loadEnv, validateServerEnv } from '../api/_lib/env.js'
import { logServerEvent } from '../api/_lib/server.js'
import handler from '../api/[...route].js'

loadEnv()
const problems = validateServerEnv()
if (problems.length > 0) {
  logServerEvent('warn', 'startup_config_warnings', { warnings: problems })
}

const PORT = Number(process.env.PORT || process.env.API_PORT || 8787)
const HOST = process.env.HOST || '0.0.0.0'

const serveBuild = process.argv.includes('--serve-dist')
const staticOptions = { public: 'dist', directoryListing: false }

async function dispatch(req, res) {
  if (!serveBuild) return handler(req, res)
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  const pathname = new URL(req.url, 'http://localhost').pathname
  if (pathname === '/api' || pathname.startsWith('/api/') || pathname === '/health' || pathname === '/health/ready') return handler(req, res)
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { Allow: 'GET, HEAD' })
    return res.end()
  }
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  const clientRoute = /^\/(?:login|admin(?:\/.*)?|account(?:\/[^/]+)?|booking\/[^/]+|sell(?:\/[^/]+){0,3})\/?$/
  if (clientRoute.test(pathname)) {
    return serve(req, res, staticOptions, {
      sendError() {
        req.url = '/'
        return serve(req, res, staticOptions)
      },
    })
  }
  return serve(req, res, staticOptions)
}

const server = http.createServer((req, res) => {
  dispatch(req, res).catch((err) => {
    logServerEvent('error', 'http_server_unhandled_error', { message: err?.message || String(err) })
    if (!res.headersSent) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: false, error: 'Internal server error' }))
    }
  })
})

server.requestTimeout = 30_000
server.headersTimeout = 15_000

server.listen(PORT, HOST, () => {
  logServerEvent('info', 'server_started', { host: HOST, port: PORT })
})

function shutdown(signal) {
  logServerEvent('info', 'server_shutdown_started', { signal })
  server.close(() => {
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 10_000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
