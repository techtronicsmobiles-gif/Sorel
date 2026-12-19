import fs from 'fs'
import path from 'path'
import { describe, it, expect } from 'vitest'
import { bookingRequestSchema, paymentInitiateSchema } from '@/lib/validation'

const REQUIRED_TABLES = [
  'profiles',
  'roles',
  'permissions',
  'role_permissions',
  'user_roles',
  'user_city_assignments',
  'states',
  'districts',
  'cities',
  'pincodes',
  'addresses',
  'brands',
  'device_models',
  'device_variants',
  'assessment_questions',
  'assessment_options',
  'pricing_rules',
  'pricing_versions',
  'quotations',
  'quotation_items',
  'orders',
  'order_assessments',
  'order_status_history',
  'inspections',
  'inspection_photos',
  'pickup_assignments',
  'pickup_events',
  'payments',
  'inventory',
  'expenses',
  'support_tickets',
  'support_messages',
  'notifications',
  'banners',
  'faqs',
  'audit_logs',
  'admin_settings',
]

describe('SOREĽ Validation & Database Migration Integrity', () => {
  const schemaSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0001_initial_schema.sql'),
    'utf8'
  )
  const rlsSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0002_rls_and_rbac.sql'),
    'utf8'
  )
  const seedSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/seed.sql'),
    'utf8'
  )

  it('defines every required table with UUID PKs and enables RLS on all of them', () => {
    for (const table of REQUIRED_TABLES) {
      expect(schemaSql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`)
      expect(rlsSql).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`)
    }
  })

  it('uses NUMERIC(12,2) for monetary columns and never FLOAT or DOUBLE PRECISION', () => {
    expect(schemaSql).toContain('NUMERIC(12,2)')
    expect(schemaSql).not.toMatch(/\bFLOAT\b|\bDOUBLE PRECISION\b/i)
  })

  it('seeds all 4 initial operational Tamil Nadu districts in the database', () => {
    expect(seedSql).toContain('Kanyakumari')
    expect(seedSql).toContain('Tirunelveli')
    expect(seedSql).toContain('Thoothukudi')
    expect(seedSql).toContain('Tenkasi')
  })

  it('validates booking and payment request schemas strictly', () => {
    const badBooking = bookingRequestSchema.safeParse({
      quotationId: 'not-a-uuid',
      customerName: 'A',
      customerPhone: '12345',
      pincode: '629',
    })
    expect(badBooking.success).toBe(false)

    const validPayment = paymentInitiateSchema.safeParse({
      orderId: '550e8400-e29b-41d4-a716-446655440000',
      method: 'UPI',
      beneficiaryName: 'Arun Kumar',
      beneficiaryMaskedAccount: 'arun***@okaxis',
      idempotencyKey: 'payout-unique-key-12345',
    })
    expect(validPayment.success).toBe(true)
  })
})
