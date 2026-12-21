import { z } from 'zod'
import { ORDER_STATUSES, PICKUP_STATUSES } from './order-state-machine.js'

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
  answers: z.record(z.string(), z.any()).refine((obj) => Object.keys(obj).length > 0, {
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
  turnstileToken: z.string().trim().max(2048).optional(),
})

export const orderStatusUpdateSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  reason: z.string().trim().max(500).optional().default(''),
  internalNotes: z.string().trim().max(1000).optional(),
})

export const customerCancelSchema = z.object({
  reason: z.string().trim().min(3, 'Please provide a brief cancellation reason.').max(400),
})

export const customerRescheduleSchema = z.object({
  pickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid pickup date.'),
  pickupSlotId: z.string().uuid('Select a valid pickup time slot.'),
  reason: z.string().trim().max(400).optional().default('Customer requested reschedule'),
})

export const pickupAssignSchema = z.object({
  orderId: z.string().uuid('Select a valid booking.'),
  agentId: z.string().uuid('Select an authorized pickup agent.'),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid pickup date.').optional(),
  pickupSlotId: z.string().uuid('Select a valid pickup slot.').optional(),
  slotLabel: z.string().trim().min(3).max(80).optional(),
  notes: z.string().trim().max(500).optional().default(''),
})

export const pickupUpdateSchema = z.object({
  id: z.string().uuid('Valid pickup assignment ID is required.'),
  status: z.enum(PICKUP_STATUSES).optional(),
  agentId: z.string().uuid('Valid pickup agent ID is required.').optional(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid pickup date.').optional(),
  pickupSlotId: z.string().uuid('Select a valid pickup slot.').optional(),
  slotLabel: z.string().trim().min(3).max(80).optional(),
  failureReason: z.string().trim().max(500).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  expectedUpdatedAt: z.string().optional(),
})

export const inspectionAssignSchema = z.object({
  inspectorId: z.string().uuid('Select an authorized inspector.'),
  notes: z.string().trim().max(500).optional().default(''),
})

export const inspectionSaveSchema = z
  .object({
    status: z.enum(['IN_PROGRESS', 'SUBMITTED', 'VERIFIED', 'REJECTED']).optional().default('SUBMITTED'),
    displayCondition: z.string().trim().max(200).optional().default(''),
    bodyCondition: z.string().trim().max(200).optional().default(''),
    batteryHealthPct: z.preprocess(
      (val) => (val === '' || val === null || val === undefined ? null : val),
      z.coerce.number().int().min(0, 'Battery health must be 0–100%.').max(100, 'Battery health must be 0–100%.').nullable()
    ),
    functionalityFindings: z.record(z.string(), z.any()).optional().default({}),
    repairHistoryNotes: z.string().trim().max(1000).optional().default(''),
    waterDamageDetected: z.boolean().optional().default(false),
    imei: z.string().trim().regex(/^\d{15}$/, 'Enter a valid 15-digit IMEI.').optional().or(z.literal('')),
    imeiVerified: z.boolean().optional().default(false),
    internalRemarks: z.string().trim().max(1000).optional().default(''),
  })
  .superRefine((data, ctx) => {
    const requiresCompleteFields = data.status !== 'IN_PROGRESS'
    if (requiresCompleteFields && data.displayCondition.trim().length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['displayCondition'],
        message: 'Display condition is required before submitting.',
      })
    }
    if (requiresCompleteFields && data.bodyCondition.trim().length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bodyCondition'],
        message: 'Body condition is required before submitting.',
      })
    }
    if (requiresCompleteFields && data.batteryHealthPct === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['batteryHealthPct'],
        message: 'Battery health percentage (0–100) is required before submitting.',
      })
    }
  })

export const inspectionUploadUrlSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('upload'),
    orderId: z.string().uuid('Valid order ID is required.'),
    photoType: z.enum(['front', 'back', 'screen_on', 'imei', 'damage', 'id_proof', 'other']).default('other'),
    contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    fileSizeBytes: z.coerce.number().int().positive().max(10 * 1024 * 1024, 'Photo must be 10 MB or smaller.'),
  }),
  z.object({
    action: z.literal('download'),
    photoId: z.string().uuid('Valid inspection photo ID is required.').optional(),
    storagePath: z.string().trim().min(5).max(300).optional(),
  }).refine((v) => Boolean(v.photoId || v.storagePath), {
    message: 'Provide photoId or storagePath.',
  }),
])

export const inspectionPhotoSaveSchema = z.object({
  storagePath: z.string().trim().min(5).max(300),
  photoType: z.enum(['front', 'back', 'screen_on', 'imei', 'damage', 'id_proof', 'other']).default('other'),
})

export const offerCreateSchema = z.object({
  offeredPrice: z.coerce.number().positive('Actual purchase price must be greater than zero.').max(500000),
  notes: z.string().trim().max(1000).optional().default(''),
})

export const offerResponseSchema = z.object({
  decision: z.enum(['ACCEPT', 'REJECT']),
  offerId: z.string().uuid('Invalid offer identifier.').optional(),
  reason: z.string().trim().max(500).optional().default(''),
})

export const paymentRecordSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than zero.').max(500000),
  method: z.enum(['UPI', 'IMPS', 'NEFT', 'BANK_TRANSFER', 'CASH']),
  beneficiaryName: z.string().trim().min(2).max(120).optional().default(''),
  beneficiaryMaskedAccount: z.string().trim().max(60).optional().default(''),
  transactionReference: z.string().trim().min(2, 'Transaction reference is required.').max(120),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid payment date (YYYY-MM-DD).'),
  status: z.enum(['PENDING', 'PAID']).default('PAID'),
  remarks: z.string().trim().max(1000).optional().default(''),
  completePurchase: z.boolean().optional().default(false),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
})

export const inventoryUpdateSchema = z.object({
  id: z.string().uuid('Valid inventory item ID required.'),
  status: z.enum(['ACQUIRED', 'IN_STORAGE', 'UNDER_REFURBISHMENT', 'READY_FOR_DISPOSITION', 'RESERVED', 'DISPOSED', 'ARCHIVED']).optional(),
  condition_grade: z.enum(['A+', 'A', 'B', 'C', 'D', 'PARTS']).optional(),
  storage_location: z.string().trim().max(120).optional(),
  refurbishment_cost: z.coerce.number().min(0).max(500000).optional(),
  notes: z.string().trim().max(1000).optional(),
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

export const profileUpdateSchema = z.object({
  full_name: z.string().trim().min(2, 'Name is required.').max(120),
  phone: indianPhoneSchema.optional().or(z.literal('')),
})

export const supportTicketCreateSchema = z.object({
  subject: z.string().trim().min(4, 'Subject must be at least 4 characters.').max(180),
  category: z.enum(['general', 'pickup', 'inspection', 'offer', 'payment', 'account']).default('general'),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  orderId: z.string().uuid().optional().nullable(),
  message: z.string().trim().min(5, 'Please describe your issue in at least 5 characters.').max(2000),
})

export const supportMessageSchema = z.object({
  body: z.string().trim().min(1, 'Message cannot be empty.').max(2000),
})

export const adminSupportUpdateSchema = z.object({
  ticketId: z.string().uuid('Valid support ticket ID required.'),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'AWAITING_CUSTOMER', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  replyBody: z.string().trim().max(2000).optional(),
  isInternal: z.boolean().optional().default(false),
})
