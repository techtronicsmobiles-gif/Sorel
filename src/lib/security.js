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
// Sliding-Window Rate Limiter
// ----------------------------------------------------------------------------
const rateStore = new Map()

export function checkRateLimit(identifier, { limit = 60, windowMs = 60_000 } = {}) {
  const now = Date.now()
  const key = String(identifier || 'anonymous')
  const entry = rateStore.get(key)

  if (!entry || now > entry.resetAt) {
    rateStore.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, remaining: limit - 1, resetAt: now + windowMs }
  }

  if (entry.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt }
  }

  entry.count += 1
  return { allowed: true, remaining: limit - entry.count, resetAt: entry.resetAt }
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
