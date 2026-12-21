/**
 * Creates or verifies BOTH Supabase Storage buckets:
 * 1. `inspection-evidence` (PRIVATE, 10MB, jpeg/png/webp) — sensitive inspection photos
 * 2. `catalogue-assets`    (PUBLIC,  5MB,  jpeg/png/webp/svg+xml) — approved brand logos, series & model images
 */
import { createClient } from '@supabase/supabase-js'
import { getServerSupabaseConfig, loadEnv } from '../api/_lib/env.js'

loadEnv()
const { url, secretKey } = getServerSupabaseConfig()
const inspectionBucket = process.env.INSPECTION_STORAGE_BUCKET || 'inspection-evidence'
const catalogueBucket = process.env.CATALOGUE_STORAGE_BUCKET || 'catalogue-assets'

if (!url || !secretKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SECRET_KEY.')
  process.exit(1)
}

const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

async function ensureBucket(name, options) {
  const { data: existing, error: listErr } = await supabase.storage.listBuckets()
  if (listErr) throw new Error(`listBuckets failed: ${listErr.message}`)
  const found = (existing || []).find((b) => b.name === name || b.id === name)
  if (!found) {
    const { error } = await supabase.storage.createBucket(name, options)
    if (error) throw new Error(`createBucket(${name}) failed: ${error.message}`)
    console.log(`Created bucket "${name}" (public=${options.public}).`)
  } else {
    const { error } = await supabase.storage.updateBucket(name, options)
    if (error) throw new Error(`updateBucket(${name}) failed: ${error.message}`)
    console.log(`Verified bucket "${name}" (public=${options.public}).`)
  }
}

async function main() {
  await ensureBucket(inspectionBucket, {
    public: false,
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  })
  await ensureBucket(catalogueBucket, {
    public: true,
    fileSizeLimit: 5 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'],
  })
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
