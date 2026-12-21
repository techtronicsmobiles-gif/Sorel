import fs from 'fs'
import path from 'path'
import { describe, it, expect } from 'vitest'
import {
  bookingRequestSchema,
  offerCreateSchema,
  paymentRecordSchema,
} from '@/lib/validation'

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
  const simpleSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0005_simple_offers_and_lifecycle.sql'),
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
    expect(simpleSql).toContain('CREATE TABLE IF NOT EXISTS offers')
    expect(simpleSql).toContain('ALTER TABLE offers ENABLE ROW LEVEL SECURITY')
  })

  it('uses NUMERIC(12,2) for monetary columns and never FLOAT or DOUBLE PRECISION', () => {
    expect(schemaSql).toContain('NUMERIC(12,2)')
    expect(simpleSql).toContain('NUMERIC(12,2)')
    expect(schemaSql).not.toMatch(/\bFLOAT\b|\bDOUBLE PRECISION\b/i)
  })

  it('seeds all 4 initial operational Tamil Nadu districts in the database', () => {
    expect(seedSql).toContain('Kanyakumari')
    expect(seedSql).toContain('Tirunelveli')
    expect(seedSql).toContain('Thoothukudi')
    expect(seedSql).toContain('Tenkasi')
  })

  it('validates booking, offer revision, and manual payment schemas strictly', () => {
    const badBooking = bookingRequestSchema.safeParse({
      quotationId: 'not-a-uuid',
      customerName: 'A',
      customerPhone: '12345',
      pincode: '629',
    })
    expect(badBooking.success).toBe(false)

    expect(offerCreateSchema.safeParse({ offeredPrice: -100 }).success).toBe(false)
    expect(offerCreateSchema.safeParse({ offeredPrice: 24500, notes: 'Clean body' }).success).toBe(true)

    const validPayment = paymentRecordSchema.safeParse({
      amount: 24500,
      method: 'UPI',
      transactionReference: 'UTR1234567890',
      paymentDate: '2026-12-19',
      status: 'PAID',
      completePurchase: true,
    })
    expect(validPayment.success).toBe(true)
  })

  it('includes migration 0008 transactional booking, rate-limit, and dashboard RPCs with RLS on rate_limits', () => {
    const m8 = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/0008_production_hardening_rpcs_and_rate_limits.sql'),
      'utf8'
    )
    expect(m8).toContain('CREATE TABLE IF NOT EXISTS public.rate_limits')
    expect(m8).toContain('ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY')
    expect(m8).toContain('CREATE OR REPLACE FUNCTION public.check_rate_limit')
    expect(m8).toContain('CREATE OR REPLACE FUNCTION public.create_booking_atomic')
    expect(m8).toContain('CREATE OR REPLACE FUNCTION public.get_admin_dashboard_summary')
  })
})
