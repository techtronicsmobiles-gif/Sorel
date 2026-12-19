import { z } from 'zod'
import { ORDER_STATUSES } from './order-state-machine'

export const indianPhoneSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number.')

export const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/, 'Enter a valid 6-digit Indian pincode.')

export const quotationRequestSchema = z.object({
  modelId: z.string().uuid('Valid device model ID is required.'),
  variantId: z.string().uuid('Valid device variant ID is required.'),
  answers: z.record(z.string(), z.string()).refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one assessment answer is required.',
  }),
})

export const bookingRequestSchema = z.object({
  quotationId: z.string().uuid('Valid server quotation ID is required.'),
  customerName: z.string().trim().min(2, 'Full name is required.').max(120),
  customerPhone: indianPhoneSchema,
  customerEmail: z.string().trim().email('Valid email required.').optional().or(z.literal('')),
  addressLine1: z.string().trim().min(5, 'Address line 1 is required.').max(240),
  addressLine2: z.string().trim().max(240).optional().or(z.literal('')),
  landmark: z.string().trim().max(160).optional().or(z.literal('')),
  districtId: z.string().uuid('Select a serviceable district.'),
  cityId: z.string().uuid('Select a serviceable city.'),
  pincode: pincodeSchema,
  pickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid pickup date.'),
  pickupSlotId: z.string().uuid('Select a valid pickup time slot.'),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
})

export const orderStatusUpdateSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  reason: z.string().trim().max(500).optional(),
  internalNotes: z.string().trim().max(1000).optional(),
})

export const offerResponseSchema = z.object({
  decision: z.enum(['ACCEPT', 'REJECT']),
  reason: z.string().trim().max(500).optional(),
})

export const pickupAssignmentSchema = z.object({
  orderId: z.string().uuid(),
  agentId: z.string().uuid(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slotLabel: z.string().trim().min(3).max(80),
})

export const pickupEventSchema = z.object({
  status: z.enum(['ASSIGNED', 'SCHEDULED', 'EN_ROUTE', 'ARRIVED', 'PICKED_UP', 'FAILED', 'RESCHEDULED', 'CANCELLED']),
  notes: z.string().trim().max(500).optional(),
  failureReason: z.string().trim().max(300).optional(),
  rescheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  rescheduledSlot: z.string().trim().max(80).optional(),
})

export const inspectionSubmitSchema = z.object({
  orderId: z.string().uuid(),
  displayCondition: z.string().trim().min(2).max(200),
  bodyCondition: z.string().trim().min(2).max(200),
  batteryHealthPct: z.coerce.number().int().min(0).max(100),
  functionalityFindings: z.record(z.string(), z.any()).default({}),
  answers: z.record(z.string(), z.string()),
  imei: z.string().trim().regex(/^\d{15}$/, 'Enter a valid 15-digit IMEI.'),
  imeiVerified: z.boolean(),
  repairHistoryNotes: z.string().trim().max(1000).optional().default(''),
  waterDamageDetected: z.boolean().default(false),
  internalRemarks: z.string().trim().max(1000).optional().default(''),
})

export const paymentInitiateSchema = z.object({
  orderId: z.string().uuid(),
  method: z.enum(['UPI', 'IMPS', 'NEFT', 'BANK_TRANSFER']),
  beneficiaryName: z.string().trim().min(2).max(120),
  beneficiaryMaskedAccount: z.string().trim().min(4).max(60),
  gatewayReference: z.string().trim().max(120).optional(),
  idempotencyKey: z.string().trim().min(8).max(128),
})

export const brandSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/),
  logo_url: z.string().trim().max(500).optional().nullable(),
  display_order: z.coerce.number().int().min(0).default(100),
  is_active: z.boolean().default(true),
})

export const modelSchema = z.object({
  brand_id: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/),
  series: z.string().trim().max(80).optional().nullable(),
  release_year: z.coerce.number().int().min(2015).max(2035).optional().nullable(),
  image_url: z.string().trim().max(500).optional().nullable(),
  has_face_id: z.boolean().default(false),
  has_fingerprint: z.boolean().default(true),
  is_popular: z.boolean().default(false),
  is_active: z.boolean().default(true),
})

export const variantSchema = z.object({
  model_id: z.string().uuid(),
  sku: z.string().trim().min(3).max(80),
  ram_gb: z.coerce.number().int().min(1).max(64).optional().nullable(),
  storage_gb: z.coerce.number().int().min(16).max(4096),
  label: z.string().trim().min(2).max(80),
  base_price: z.coerce.number().min(0).max(500000),
  min_price: z.coerce.number().min(0).max(500000).default(500),
  is_active: z.boolean().default(true),
})

export const supportTicketSchema = z.object({
  orderId: z.string().uuid().optional().nullable(),
  subject: z.string().trim().min(4).max(160),
  category: z.enum(['general', 'pickup', 'inspection', 'offer', 'payment', 'account']).default('general'),
  message: z.string().trim().min(10).max(2000),
})

export const addressSchema = z.object({
  label: z.string().trim().min(2).max(40).default('Home'),
  recipient_name: z.string().trim().min(2).max(120),
  phone: indianPhoneSchema,
  line1: z.string().trim().min(5).max(240),
  line2: z.string().trim().max(240).optional().default(''),
  landmark: z.string().trim().max(160).optional().default(''),
  district_id: z.string().uuid(),
  city_id: z.string().uuid(),
  pincode_id: z.string().uuid(),
  is_default: z.boolean().default(false),
})
