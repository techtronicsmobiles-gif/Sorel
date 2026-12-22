import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'
import { cwd } from 'node:process'
import apiHandler from './api/[...route].js'
import { loadEnv as loadServerEnv, validateServerEnv } from './api/_lib/env.js'

function sorelDevApiPlugin() {
  return {
    name: 'sorel-dev-api',
    configureServer(server) {
      loadServerEnv()
      const problems = validateServerEnv()
      if (problems.length > 0) {
        console.warn('[SOREĽ Dev API] Configuration warnings:')
        for (const p of problems) console.warn('  -', p)
      }
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) return next()
        apiHandler(req, res).catch((err) => {
          console.error('[SOREĽ Dev API Error]', err?.message || err)
          if (!res.headersSent) {
            res.statusCode = 500
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ ok: false, error: 'Internal server error' }))
          }
        })
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { VITE_SITE_ORIGIN: origin } = loadEnv(mode, cwd())
  return {
    devtools: {
      apply: 'serve',
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/framer-motion')) return 'vendor-motion'
            if (id.includes('node_modules/@supabase')) return 'vendor-supabase'
            if (id.includes('node_modules/lucide-react')) return 'vendor-icons'
            if (id.includes('node_modules/react')) return 'vendor-react'
            return undefined
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      sorelDevApiPlugin(),
      {
        name: 'social-image-url',
        transformIndexHtml(html) {
          return origin
            ? html.replaceAll(
                'content="/social-card.png"',
                'content="' + new URL('/social-card.png', origin).href + '"',
              )
            : html
        },
      },
    ],
  }
})
