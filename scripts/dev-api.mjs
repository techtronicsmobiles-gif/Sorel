import http from 'http'
import { loadEnv, validateServerEnv } from '../api/_lib/env.js'
import handler from '../api/[...route].js'

loadEnv()
const problems = validateServerEnv()
if (problems.length > 0) {
  console.warn('[SOREĽ API Startup Warnings]')
  for (const p of problems) console.warn('  -', p)
}

const PORT = Number(process.env.API_PORT || 8787)

const server = http.createServer((req, res) => {
  handler(req, res).catch((err) => {
    console.error('[SOREĽ Dev API Error]', err?.message || err)
    if (!res.headersSent) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ ok: false, error: 'Internal server error' }))
    }
  })
})

server.listen(PORT, () => {
  console.log(`SOREĽ local API server listening on http://localhost:${PORT}`)
})
