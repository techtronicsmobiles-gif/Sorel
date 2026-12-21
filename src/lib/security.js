import crypto from 'crypto'

// ----------------------------------------------------------------------------
// IMEI Validation, Hashing & Masking (never expose raw IMEI in responses)
// ----------------------------------------------------------------------------
export function isValidImei(imei) {
  const cleaned = String(imei || '').replace(/\D/g, '')
  if (cleaned.length !== 15) return false
  let sum = 0
  for (let i = 0; i < 15; i++) {
    let digit = Number(cleaned[i])
    if (i % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

export function hashImei(imei) {
  const cleaned = String(imei || '').replace(/\D/g, '')
  const salt = process.env.IMEI_HASH_SALT || 'sorel-dev-imei-salt'
  return crypto.createHmac('sha256', salt).update(cleaned).digest('hex')
}

export function maskImei(imei) {
  const cleaned = String(imei || '').replace(/\D/g, '')
  if (cleaned.length < 4) return '***********'
  return `***********${cleaned.slice(-4)}`
}

export function formatMaskedImeiFromLast4(last4) {
  if (!last4) return 'Not verified'
  return `***********${String(last4).slice(-4)}`
}

// ----------------------------------------------------------------------------
// Safe PostgREST Filter & Identifier Sanitization
// Prevents PostgREST .or() filter syntax injection via commas, parens, or dots.
// ----------------------------------------------------------------------------
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ORDER_REF_REGEX = /^[A-Z0-9-]{4,64}$/

export function isValidUuid(value) {
  return UUID_REGEX.test(String(value || '').trim())
}

export function sanitizeOrderReference(input) {
  const cleaned = String(input || '').trim().toUpperCase()
  if (!ORDER_REF_REGEX.test(cleaned)) return null
  return cleaned
}

export function sanitizePostgrestSearch(input, maxLength = 80) {
  return String(input || '')
    .trim()
    .slice(0, maxLength)
    .replace(/[,()*%\\'"`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// ----------------------------------------------------------------------------
// File Upload Validation (Inspection & Catalogue Assets)
// ----------------------------------------------------------------------------
export const ALLOWED_INSPECTION_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
])

export const ALLOWED_CATALOGUE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
])

export function validateUploadMetadata({
  contentType,
  fileSizeBytes,
  allowedTypes = ALLOWED_INSPECTION_MIME_TYPES,
  maxBytes = 10 * 1024 * 1024,
}) {
  if (!contentType || !allowedTypes.has(String(contentType).toLowerCase())) {
    return {
      valid: false,
      error: `Unsupported file type. Allowed: ${Array.from(allowedTypes).join(', ')}.`,
    }
  }
  const bytes = Number(fileSizeBytes)
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { valid: false, error: 'Valid file size is required.' }
  }
  if (bytes > maxBytes) {
    return {
      valid: false,
      error: `File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    }
  }
  return { valid: true }
}

// ----------------------------------------------------------------------------
// Payment Webhook HMAC-SHA256 Verification (Timing-Safe)
// ----------------------------------------------------------------------------
export function verifyWebhookSignature(rawBody, signatureHeader, secret = process.env.PAYMENT_WEBHOOK_SECRET) {
  if (!rawBody || !signatureHeader || !secret) return false
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex')

  const sigBuf = Buffer.from(String(signatureHeader).trim(), 'utf8')
  const expBuf = Buffer.from(expected, 'utf8')
  if (sigBuf.length !== expBuf.length) return false
  return crypto.timingSafeEqual(sigBuf, expBuf)
}

// ----------------------------------------------------------------------------
// Optional Cloudflare Turnstile Anti-Bot Verification
// ----------------------------------------------------------------------------
export async function verifyTurnstileToken(token, remoteIp) {
  const secret = (process.env.TURNSTILE_SECRET_KEY || '').trim()
  if (!secret) return { enforced: false, success: true }
  if (!token) {
    return { enforced: true, success: false, error: 'Bot verification challenge is required.' }
  }
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    const body = new URLSearchParams({
      secret,
      response: String(token),
      ...(remoteIp ? { remoteip: String(remoteIp) } : {}),
    })
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: controller.signal,
    })
    clearTimeout(timer)
    const json = await res.json()
    return {
      enforced: true,
      success: Boolean(json?.success),
      error: json?.success ? undefined : 'Bot verification failed. Please retry.',
    }
  } catch {
    return { enforced: true, success: false, error: 'Unable to verify anti-bot challenge.' }
  }
}

// ----------------------------------------------------------------------------
// OTP Hashing & Verification
// ----------------------------------------------------------------------------
export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000))
}

export function hashOtp(phone, code) {
  const salt = process.env.IMEI_HASH_SALT || 'sorel-otp-salt'
  return crypto.createHmac('sha256', salt).update(`${phone}:${code}`).digest('hex')
}

export function verifyOtpHash(phone, code, expectedHash) {
  if (!phone || !code || !expectedHash) return false
  const computed = hashOtp(phone, code)
  const a = Buffer.from(computed, 'utf8')
  const b = Buffer.from(expectedHash, 'utf8')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

// ----------------------------------------------------------------------------
// Local Development Sliding-Window Rate Limiter Fallback
// WARNING: In-memory Map resets across serverless instances and cold starts.
// Production APIs MUST use api/_lib/rate-limit.js (Upstash Redis or Postgres RPC).
// ----------------------------------------------------------------------------
const rateStore = new Map()

export function checkRateLimit(identifier, { limit = 60, windowMs = 60_000 } = {}) {
  const now = Date.now()
  if (rateStore.size > 5000) {
    for (const [k, v] of rateStore.entries()) {
      if (now > v.resetAt) rateStore.delete(k)
    }
  }
  const key = String(identifier || 'anonymous')
  const entry = rateStore.get(key)

  if (!entry || now > entry.resetAt) {
    rateStore.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, remaining: limit - 1, resetAt: now + windowMs, backend: 'memory-dev-fallback' }
  }

  if (entry.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt, backend: 'memory-dev-fallback' }
  }

  entry.count += 1
  return { allowed: true, remaining: limit - entry.count, resetAt: entry.resetAt, backend: 'memory-dev-fallback' }
}

export function getClientIpFromHeaders(headers = {}) {
  const get = (k) => (typeof headers.get === 'function' ? headers.get(k) : headers[k] || headers[k.toLowerCase()])
  return (
    get('cf-connecting-ip') ||
    String(get('x-forwarded-for') || '').split(',')[0].trim() ||
    get('x-real-ip') ||
    '127.0.0.1'
  )
}

// ----------------------------------------------------------------------------
// Safe Log Redaction (Never leak tokens, secrets, IMEIs, OTPs, or passwords)
// ----------------------------------------------------------------------------
const REDACT_KEYS = /secret|token|password|authorization|cookie|otp|imei|apikey|api_key|key/i

export function redactSensitiveFields(obj) {
  if (!obj || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) return obj.map(redactSensitiveFields)
  const out = {}
  for (const [k, v] of Object.entries(obj)) {
    if (REDACT_KEYS.test(k)) {
      out[k] = '[REDACTED]'
    } else if (v && typeof v === 'object') {
      out[k] = redactSensitiveFields(v)
    } else {
      out[k] = v
    }
  }
  return out
}
