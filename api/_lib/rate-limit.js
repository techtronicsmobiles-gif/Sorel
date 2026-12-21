import { checkRateLimit as memoryRateLimit } from '../../src/lib/security.js'

let warnedMemoryFallback = false

/**
 * Distributed, multi-instance / serverless-safe rate limiter.
 *
 * Resolution priority:
 *   1. Upstash Redis REST API (if UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are set)
 *   2. Supabase PostgreSQL atomic sliding-window RPC (`public.check_rate_limit`, migration 0008)
 *   3. Local in-memory Map fallback (development / offline tests only; logs a production warning)
 */
export async function enforceRateLimit(
  adminClient,
  identifier,
  { limit = 30, windowMs = 60_000 } = {}
) {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000))
  const key = `sorel:rl:${String(identifier || 'anonymous').slice(0, 160)}`

  // 1. Upstash Redis REST (zero extra npm dependencies, works across all serverless regions)
  const redisUrl = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '')
  const redisToken = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim()
  if (redisUrl && redisToken) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 2500)
      const res = await fetch(`${redisUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${redisToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', key],
          ['EXPIRE', key, String(windowSeconds), 'NX'],
          ['TTL', key],
        ]),
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (res.ok) {
        const results = await res.json()
        const count = Number(results?.[0]?.result ?? 1)
        const ttl = Math.max(1, Number(results?.[2]?.result ?? windowSeconds))
        return {
          allowed: count <= limit,
          remaining: Math.max(0, limit - count),
          resetAt: Date.now() + ttl * 1000,
          retryAfterSeconds: count <= limit ? 0 : ttl,
          backend: 'upstash-redis',
        }
      }
    } catch {
      // Fall through cleanly to Postgres or memory fallback
    }
  }

  // 2. Supabase PostgreSQL atomic rate-limit RPC (shared across all instances)
  if (adminClient) {
    try {
      const { data, error } = await adminClient.rpc('check_rate_limit', {
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      })
      if (!error && data) {
        const row = Array.isArray(data) ? data[0] : data
        if (row && typeof row.allowed === 'boolean') {
          const resetMs = row.reset_at ? new Date(row.reset_at).getTime() : Date.now() + windowMs
          const retryAfterSeconds = row.allowed ? 0 : Math.max(1, Math.ceil((resetMs - Date.now()) / 1000))
          return {
            allowed: row.allowed,
            remaining: Number(row.remaining ?? 0),
            resetAt: resetMs,
            retryAfterSeconds,
            backend: 'postgres-rpc',
          }
        }
      }
    } catch {
      // Migration 0008 may not be applied yet; fall back cleanly
    }
  }

  // 3. Development / Offline fallback (NEVER represented as distributed production protection)
  if (process.env.NODE_ENV === 'production' && !warnedMemoryFallback) {
    warnedMemoryFallback = true
    console.warn(
      '[SOREĽ RateLimit] Using in-memory fallback. Configure UPSTASH_REDIS_REST_URL/TOKEN or apply migration 0008 for multi-instance rate limiting.'
    )
  }
  const local = memoryRateLimit(key, { limit, windowMs })
  return {
    ...local,
    retryAfterSeconds: local.allowed ? 0 : Math.max(1, Math.ceil((local.resetAt - Date.now()) / 1000)),
  }
}
