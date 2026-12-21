/**
 * SOREĽ Catalogue & Reference Seed Script (Idempotent)
 * Populates brands, device_models, device_variants from the approved licensed
 * assets in src/data/ into Supabase PostgreSQL using SUPABASE_SECRET_KEY.
 *
 * Usage:
 *   npm run db:seed
 */
import { createClient } from '@supabase/supabase-js'
import { getServerSupabaseConfig, loadEnv, validateServerEnv } from '../api/_lib/env.js'
import { brands } from '../src/data/brands.js'
import { models } from '../src/data/models.js'
import { variants } from '../src/data/variants.js'
import {
  demoBasePrices,
  demoModelPrices,
  demoStorageAdditions,
} from '../src/data/demoPricing.js'

loadEnv()
const { url: supabaseUrl, secretKey } = getServerSupabaseConfig()

if (!supabaseUrl || !secretKey) {
  console.error('Missing Supabase credentials for seeding:')
  for (const p of validateServerEnv()) console.error(' -', p)
  process.exit(1)
}

const supabase = createClient(supabaseUrl, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

function formatDbError(context, error) {
  if (!error) return `${context}: Unknown error`
  if (error.code === '42501') {
    return (
      `${context}: Permission denied (PostgreSQL 42501).\n` +
      `Apply supabase/migrations/0006_grants_for_data_api.sql in the Supabase SQL Editor to grant service_role privileges.`
    )
  }
  if (error.code === 'PGRST205') {
    return (
      `${context}: Table not found in schema cache (PGRST205).\n` +
      `Apply supabase/migrations/0001_initial_schema.sql through 0006_grants_for_data_api.sql first.`
    )
  }
  return `${context}: ${error.message || error.code}`
}

function parseStorageGb(label) {
  if (!label) return 128
  if (label.includes('TB')) return Number.parseInt(label, 10) * 1024
  return Number.parseInt(label, 10) || 128
}

function parseRamGb(label) {
  if (!label) return null
  return Number.parseInt(label, 10) || null
}

function computeInitialBasePrice(brandSlug, modelSlug, storageGb) {
  const modelBase = demoModelPrices[modelSlug] ?? demoBasePrices[brandSlug] ?? demoBasePrices.default
  const storageBonus = demoStorageAdditions[storageGb] ?? 0
  return Number((modelBase + storageBonus).toFixed(2))
}

async function seedCatalogue() {
  const modelsWithImages = models.filter((m) => Boolean(m.image_url)).length
  console.log(`Loaded catalogue data: ${brands.length} brands, ${models.length} models (${modelsWithImages} with images), ${variants.length} variants.`)

  console.log('Seeding SOREĽ brands...')
  const brandIdMap = new Map()

  for (let i = 0; i < brands.length; i++) {
    const b = brands[i]
    const { data, error } = await supabase
      .from('brands')
      .upsert(
        {
          slug: b.id,
          name: b.name,
          logo_url: b.logo,
          display_order: (i + 1) * 10,
          is_active: true,
        },
        { onConflict: 'slug' }
      )
      .select('id, slug')
      .single()

    if (error) throw new Error(formatDbError(`Brand seed failed (${b.id})`, error))
    brandIdMap.set(data.slug, data.id)
  }

  console.log(`Seeded ${brandIdMap.size} brands. Seeding device models...`)
  const modelIdMap = new Map()

  for (const m of models) {
    const brandUuid = brandIdMap.get(m.brandId)
    if (!brandUuid) continue
    const { data, error } = await supabase
      .from('device_models')
      .upsert(
        {
          brand_id: brandUuid,
          slug: m.id,
          name: m.name,
          image_url: m.image_url,
          image_source_url: m.source_image_url,
          image_attribution: m.image_source,
          has_face_id: m.brandId === 'apple',
          has_fingerprint: m.brandId !== 'apple',
          is_popular: Boolean(m.popular),
          is_active: true,
        },
        { onConflict: 'slug' }
      )
      .select('id, slug')
      .single()

    if (error) throw new Error(formatDbError(`Model seed failed (${m.id})`, error))
    modelIdMap.set(data.slug, { id: data.id, brandSlug: m.brandId })
  }

  console.log(`Seeded ${modelIdMap.size} models. Seeding variants...`)
  let variantCount = 0

  for (const v of variants) {
    const modelMeta = modelIdMap.get(v.modelId)
    if (!modelMeta) continue
    const storageGb = parseStorageGb(v.storage)
    const ramGb = parseRamGb(v.ram)
    const label = ramGb ? `${ramGb} GB RAM / ${v.storage}` : v.storage
    const basePrice = computeInitialBasePrice(modelMeta.brandSlug, v.modelId, storageGb)

    const { error } = await supabase.from('device_variants').upsert(
      {
        model_id: modelMeta.id,
        sku: v.id.toUpperCase(),
        ram_gb: ramGb,
        storage_gb: storageGb,
        label,
        colours: v.colours ?? [],
        base_price: basePrice,
        min_price: Math.max(500, Math.round(basePrice * 0.15)),
        is_active: true,
      },
      { onConflict: 'sku' }
    )

    if (error) throw new Error(formatDbError(`Variant seed failed (${v.id})`, error))
    variantCount++
  }

  console.log(`Seeded ${variantCount} variants successfully (idempotent).`)
}

seedCatalogue().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
