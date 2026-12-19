/**
 * SOREĽ server-side environment loader & validator.
 *
 * - Loads `.env.local` then `.env` from the project root for local Node processes
 *   (Vite dev middleware, scripts, tests). On Vercel the platform injects env vars,
 *   and existing process.env values always take precedence over file values.
 * - Supports modern Supabase keys (publishable / secret) with backward
 *   compatibility for legacy anon / service_role variables.
 * - NEVER logs secret values.
 */
import fs from 'fs'
import path from 'path'

let loaded = false

function parseEnvFile(content) {
  const out = {}
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const idx = line.indexOf('=')
    if (idx === -1) continue
    const key = line.slice(0, idx).trim().replace(/^export\s+/, '')
    let value = line.slice(idx + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

export function loadEnv(rootDir = process.cwd()) {
  if (loaded) return
  loaded = true
  if (process.env.VERCEL) return
  for (const file of ['.env.local', '.env']) {
    const full = path.join(rootDir, file)
    if (!fs.existsSync(full)) continue
    const parsed = parseEnvFile(fs.readFileSync(full, 'utf8'))
    for (const [k, v] of Object.entries(parsed)) {
      if (process.env[k] === undefined || process.env[k] === '') process.env[k] = v
    }
  }
}

const PLACEHOLDER = /your-project-ref|your-supabase|replace-with|^$/i

function clean(value) {
  const v = String(value || '').trim()
  return PLACEHOLDER.test(v) ? '' : v
}

export function getServerSupabaseConfig() {
  loadEnv()
  const url = clean(process.env.SUPABASE_URL) || clean(process.env.VITE_SUPABASE_URL)
  const secretKey = clean(process.env.SUPABASE_SECRET_KEY) || clean(process.env.SUPABASE_SERVICE_ROLE_KEY)
  const publishableKey =
    clean(process.env.SUPABASE_PUBLISHABLE_KEY) ||
    clean(process.env.VITE_SUPABASE_PUBLISHABLE_KEY) ||
    clean(process.env.VITE_SUPABASE_ANON_KEY)
  return { url: url.replace(/\/$/, ''), secretKey, publishableKey }
}

/**
 * Returns a list of actionable configuration problems (no secret values).
 */
export function validateServerEnv() {
  const { url, secretKey, publishableKey } = getServerSupabaseConfig()
  const problems = []
  if (!url) problems.push('SUPABASE_URL (or VITE_SUPABASE_URL) is missing. Copy it from Supabase Dashboard → Project Settings → API.')
  else if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url)) {
    problems.push('SUPABASE_URL does not look like a Supabase project URL (https://<ref>.supabase.co).')
  }
  if (!secretKey) problems.push('SUPABASE_SECRET_KEY is missing. Create one in Supabase Dashboard → Project Settings → API Keys → Secret keys.')
  else if (secretKey.startsWith('sb_publishable_')) problems.push('SUPABASE_SECRET_KEY contains a publishable key. Use an sb_secret_ key.')
  if (!publishableKey) problems.push('VITE_SUPABASE_PUBLISHABLE_KEY is missing (required by the browser client).')
  else if (publishableKey.startsWith('sb_secret_')) problems.push('VITE_SUPABASE_PUBLISHABLE_KEY contains a SECRET key. This would leak to the browser. Replace it immediately with an sb_publishable_ key.')
  const { url: u2 } = { url: clean(process.env.VITE_SUPABASE_URL).replace(/\/$/, '') }
  if (url && u2 && u2 !== url) problems.push('VITE_SUPABASE_URL and SUPABASE_URL point to different Supabase projects.')
  return problems
}

export function getImeiSalt() {
  loadEnv()
  return clean(process.env.IMEI_HASH_SALT)
}
