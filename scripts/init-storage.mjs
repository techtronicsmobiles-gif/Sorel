/**
 * Creates or verifies the private `inspection-evidence` Supabase Storage bucket.
 * Enforces: public = false, 10 MB limit, image MIME types only.
 */
import { createClient } from '@supabase/supabase-js'
import { getServerSupabaseConfig, loadEnv } from '../api/_lib/env.js'

loadEnv()
const { url, secretKey } = getServerSupabaseConfig()
const bucketName = process.env.INSPECTION_STORAGE_BUCKET || 'inspection-evidence'

if (!url || !secretKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_SECRET_KEY.')
  process.exit(1)
}

const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const options = {
  public: false,
  fileSizeLimit: 10 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
}

async function main() {
  const { data: existing, error: listErr } = await supabase.storage.listBuckets()
  if (listErr) throw new Error(`listBuckets failed: ${listErr.message}`)

  const found = (existing || []).find((b) => b.name === bucketName || b.id === bucketName)
  if (!found) {
    const { error } = await supabase.storage.createBucket(bucketName, options)
    if (error) throw new Error(`createBucket failed: ${error.message}`)
    console.log(`Created private storage bucket "${bucketName}" (public=false, max=10MB, jpeg/png/webp).`)
  } else {
    const { error } = await supabase.storage.updateBucket(bucketName, options)
    if (error) throw new Error(`updateBucket failed: ${error.message}`)
    console.log(`Verified & hardened private storage bucket "${bucketName}" (public=false, max=10MB, jpeg/png/webp).`)
  }
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
