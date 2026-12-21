/**
 * SOREĽ Read-Only Supabase Storage Backup & Integrity Verification Script
 *
 * Downloads all objects from `inspection-evidence` (private) and `catalogue-assets`
 * (public) into a local timestamped backup folder and writes a SHA-256 `manifest.json`.
 * NEVER modifies or deletes anything in Supabase Storage.
 *
 * Usage:
 *   node scripts/backup-storage.mjs --out backups/storage-20261221
 *   node scripts/backup-storage.mjs --verify backups/storage-20261221
 */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { createClient } from '@supabase/supabase-js'
import { getServerSupabaseConfig, loadEnv } from '../api/_lib/env.js'

loadEnv()

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

async function listAllObjects(supabase, bucket, prefix = '') {
  const results = []
  let offset = 0
  const limit = 100
  while (true) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, {
      limit,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) throw new Error(`Failed to list ${bucket}/${prefix}: ${error.message}`)
    if (!data || data.length === 0) break
    for (const item of data) {
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name
      if (item.id === null) {
        const nested = await listAllObjects(supabase, bucket, fullPath)
        results.push(...nested)
      } else {
        results.push({
          path: fullPath,
          size: item.metadata?.size ?? null,
          mimetype: item.metadata?.mimetype ?? null,
          updated_at: item.updated_at || null,
        })
      }
    }
    if (data.length < limit) break
    offset += limit
  }
  return results
}

async function runBackup(outDir) {
  const { url, secretKey } = getServerSupabaseConfig()
  if (!url || !secretKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SECRET_KEY in environment.')
  }
  const supabase = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const buckets = [
    process.env.INSPECTION_STORAGE_BUCKET || 'inspection-evidence',
    process.env.CATALOGUE_STORAGE_BUCKET || 'catalogue-assets',
  ]

  fs.mkdirSync(outDir, { recursive: true })
  const manifest = {
    created_at: new Date().toISOString(),
    buckets: {},
    total_files: 0,
    total_bytes: 0,
  }

  for (const bucket of buckets) {
    const files = await listAllObjects(supabase, bucket)
    manifest.buckets[bucket] = []
    for (const f of files) {
      const { data: blob, error } = await supabase.storage.from(bucket).download(f.path)
      if (error) throw new Error(`Download failed (${bucket}/${f.path}): ${error.message}`)
      const buf = Buffer.from(await blob.arrayBuffer())
      const localPath = path.join(outDir, bucket, ...f.path.split('/'))
      fs.mkdirSync(path.dirname(localPath), { recursive: true })
      fs.writeFileSync(localPath, buf)
      const hash = sha256(buf)
      manifest.buckets[bucket].push({
        path: f.path,
        bytes: buf.length,
        mimetype: f.mimetype,
        sha256: hash,
      })
      manifest.total_files += 1
      manifest.total_bytes += buf.length
    }
  }

  const manifestPath = path.join(outDir, 'manifest.json')
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
  console.log(`Storage backup complete: ${manifest.total_files} file(s), ${manifest.total_bytes} bytes -> ${outDir}`)
}

function runVerify(dir) {
  const manifestPath = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifest not found: ${manifestPath}`)
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  let checked = 0
  for (const [bucket, files] of Object.entries(manifest.buckets || {})) {
    for (const f of files) {
      const localPath = path.join(dir, bucket, ...f.path.split('/'))
      if (!fs.existsSync(localPath)) {
        throw new Error(`Missing backup file: ${localPath}`)
      }
      const buf = fs.readFileSync(localPath)
      if (buf.length !== f.bytes || sha256(buf) !== f.sha256) {
        throw new Error(`Checksum mismatch for ${bucket}/${f.path}`)
      }
      checked += 1
    }
  }
  console.log(`Verified ${checked} backed-up storage file(s) with matching SHA-256 checksums.`)
}

const args = process.argv.slice(2)
const verifyIdx = args.indexOf('--verify')
const outIdx = args.indexOf('--out')

try {
  if (verifyIdx !== -1) {
    const dir = args[verifyIdx + 1]
    if (!dir) throw new Error('Provide backup directory after --verify')
    runVerify(path.resolve(dir))
  } else {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const dir = outIdx !== -1 && args[outIdx + 1] ? args[outIdx + 1] : `backups/storage-${stamp}`
    await runBackup(path.resolve(dir))
  }
} catch (err) {
  console.error('[SOREĽ Storage Backup Error]', err?.message || err)
  process.exit(1)
}
