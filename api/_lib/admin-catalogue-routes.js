import {
  MEDIA_MAX_BODY_BYTES,
  applyRateLimit,
  ok,
  fail,
  readJsonBody,
  recordAudit,
} from './server.js'
import { calculateServerValuation } from '../../src/lib/pricing.js'
import { createCloudinaryUploadSignature } from '../../src/lib/cloudinary.js'
import { hasPermissionInSet } from '../../src/lib/rbac.js'
import {
  ALLOWED_CATALOGUE_MIME_TYPES,
  isValidUuid,
  sanitizePostgrestSearch,
  validateUploadMetadata,
} from '../../src/lib/security.js'

function checkPerm(actor, res, perm) {
  if (!hasPermissionInSet(actor.roles, actor.permissions, perm)) {
    fail(res, `Forbidden: Missing permission (${Array.isArray(perm) ? perm.join(' or ') : perm}).`, 403)
    return false
  }
  return true
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function inferSeriesName(modelName = '') {
  const clean = String(modelName)
    .replace(/^(Samsung |Lenovo |Moto |Motorola |vivo |OPPO |realme |Redmi |POCO |OnePlus |Xiaomi |Google |Apple )/i, '')
    .trim()
  const match = clean.match(/^(?:Galaxy )?([A-Za-z]+(?:\s\d+)?)/)
  return (match?.[1] || clean.split(' ')[0] || 'General') + ' Series'
}

export async function handleAdminCatalogueAndNetwork(req, res, pathname, searchParams, actor, admin, ip) {
  const method = req.method

  // --------------------------------------------------------------------------
  // 1. Public Catalogue Media Upload (Supabase Storage `catalogue-assets` OR Cloudinary)
  // --------------------------------------------------------------------------
  const bannerUpload = pathname === '/api/admin/banners/upload'
  if ((bannerUpload || pathname === '/api/admin/media/upload') && method === 'POST') {
    if (!checkPerm(actor, res, bannerUpload ? 'cms.manage' : 'catalogue.edit')) return true
    if (!(await applyRateLimit(res, admin, `media-upload:${actor.user.id}`, { limit: 30, windowMs: 60_000 }))) return true
    const body = await readJsonBody(req, MEDIA_MAX_BODY_BYTES)
    if (!body) return fail(res, 'Invalid JSON body.', 400)

    if (!bannerUpload && body.provider === 'cloudinary-signature') {
      const sig = createCloudinaryUploadSignature({ folder: body.folder })
      return ok(res, sig)
    }

    const { filename = 'asset.webp', contentType = 'image/webp', dataBase64, folder = 'general' } = body
    if (!dataBase64) return fail(res, 'Image data is required.', 400)

    const cleanBase64 = String(dataBase64).replace(/^data:[^;]+;base64,/, '')
    const buffer = Buffer.from(cleanBase64, 'base64')
    const metaCheck = validateUploadMetadata({
      contentType,
      fileSizeBytes: buffer.length,
      allowedTypes: ALLOWED_CATALOGUE_MIME_TYPES,
      maxBytes: 5 * 1024 * 1024,
    })
    if (!metaCheck.valid) return fail(res, metaCheck.error, 400)

    const ext = String(filename).split('.').pop()?.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webp'
    const safeFolder = String(folder).replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'general'
    const path = `${bannerUpload ? 'banners' : safeFolder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
    const bucket = process.env.CATALOGUE_STORAGE_BUCKET || 'catalogue-assets'

    const { error: uploadErr } = await admin.storage.from(bucket).upload(path, buffer, {
      contentType,
      upsert: false,
    })
    if (uploadErr) return fail(res, `Upload failed: ${uploadErr.message}`, 500)

    const { data: pub } = admin.storage.from(bucket).getPublicUrl(path)
    await recordAudit({
      actorId: actor.user.id,
      actorRole: actor.roles[0],
      action: 'CATALOGUE_IMAGE_UPLOADED',
      entityType: 'storage',
      entityId: path,
      afterState: { bucket, contentType, bytes: buffer.length },
      ipAddress: ip,
    })
    return ok(res, { bucket, path, url: pub.publicUrl }, 201)
  }

  // --------------------------------------------------------------------------
  // 2. BRANDS CRUD (All seeded + create/edit/toggle/archive)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/brands') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'catalogue.view')) return true
      const search = sanitizePostgrestSearch(searchParams.get('search'))
      const showArchived = searchParams.get('archived') === 'true'
      let q = admin.from('brands').select('*, device_models(id, is_active, deleted_at)').order('display_order').order('name')
      if (!showArchived) q = q.is('deleted_at', null)
      if (search) q = q.ilike('name', `%${search}%`)
      const { data, error } = await q
      if (error) return fail(res, error.message, 500)
      const enriched = (data || []).map((b) => ({
        ...b,
        model_count: (b.device_models || []).filter((m) => !m.deleted_at).length,
        active_model_count: (b.device_models || []).filter((m) => !m.deleted_at && m.is_active).length,
        device_models: undefined,
      }))
      return ok(res, enriched)
    }
    if (method === 'POST') {
      if (!checkPerm(actor, res, 'catalogue.create')) return true
      const body = await readJsonBody(req)
      if (!body?.name?.trim()) return fail(res, 'Brand name is required.', 400)
      const slug = slugify(body.slug || body.name)
      const { data, error } = await admin
        .from('brands')
        .insert({
          name: body.name.trim(),
          slug,
          logo_url: body.logo_url || null,
          display_order: Number(body.display_order ?? 100),
          is_active: body.is_active !== false,
        })
        .select('*')
        .single()
      if (error) return fail(res, error.code === '23505' ? 'A brand with that name or slug already exists.' : error.message, error.code === '23505' ? 409 : 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'BRAND_CREATED', entityType: 'brands', entityId: data.id, afterState: data, ipAddress: ip })
      return ok(res, data, 201)
    }
    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'catalogue.edit')) return true
      const body = await readJsonBody(req)
      if (!body?.id || !isValidUuid(body.id)) return fail(res, 'Valid brand id is required.', 400)
      const patch = {}
      if (body.name !== undefined) patch.name = String(body.name).trim()
      if (body.slug !== undefined) patch.slug = slugify(body.slug)
      if (body.logo_url !== undefined) patch.logo_url = body.logo_url || null
      if (body.display_order !== undefined) patch.display_order = Number(body.display_order)
      if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active)
      if (body.restore === true) patch.deleted_at = null
      const { data, error } = await admin.from('brands').update(patch).eq('id', body.id).select('*').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'BRAND_UPDATED', entityType: 'brands', entityId: body.id, afterState: patch, ipAddress: ip })
      return ok(res, data)
    }
    if (method === 'DELETE') {
      if (!checkPerm(actor, res, ['catalogue.delete', 'catalogue.edit'])) return true
      const id = searchParams.get('id')
      if (!id || !isValidUuid(id)) return fail(res, 'Valid brand id required.', 400)
      const { error } = await admin.from('brands').update({ deleted_at: new Date().toISOString(), is_active: false }).eq('id', id)
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'BRAND_ARCHIVED', entityType: 'brands', entityId: id, ipAddress: ip })
      return ok(res, { archived: true })
    }
  }

  // --------------------------------------------------------------------------
  // 3. MOBILE SERIES CRUD
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/series') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'catalogue.view')) return true
      const { data: seriesRows, error: sErr } = await admin
        .from('device_series')
        .select('*, brands(id, name, slug)')
        .is('deleted_at', null)
        .order('display_order')
        .order('name')

      if (!sErr) {
        const { data: models } = await admin.from('device_models').select('id, series, series_id, brand_id').is('deleted_at', null)
        const enriched = (seriesRows || []).map((s) => ({
          ...s,
          model_count: (models || []).filter((m) => m.series_id === s.id || (m.brand_id === s.brand_id && m.series === s.name)).length,
        }))
        return ok(res, { items: enriched, normalizedTable: true })
      }

      const { data: models, error: mErr } = await admin
        .from('device_models')
        .select('id, brand_id, name, series, is_active, brands(id, name, slug)')
        .is('deleted_at', null)
        .order('name')
      if (mErr) return fail(res, mErr.message, 500)

      const map = new Map()
      for (const m of models || []) {
        const sName = m.series || inferSeriesName(m.name)
        const key = `${m.brand_id}::${sName}`
        const cur = map.get(key) || {
          id: key,
          brand_id: m.brand_id,
          brands: m.brands,
          name: sName,
          slug: slugify(`${m.brands?.slug || 'brand'}-${sName}`),
          is_active: true,
          display_order: 100,
          model_count: 0,
          model_ids: [],
          derived: true,
        }
        cur.model_count += 1
        cur.model_ids.push(m.id)
        map.set(key, cur)
      }
      return ok(res, { items: Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name)), normalizedTable: false })
    }

    if (method === 'POST') {
      if (!checkPerm(actor, res, 'catalogue.create')) return true
      const body = await readJsonBody(req)
      if (!body?.brand_id || !body?.name?.trim()) return fail(res, 'Brand and series name are required.', 400)
      const slug = slugify(body.slug || `${body.name}`)
      const { data, error } = await admin
        .from('device_series')
        .insert({
          brand_id: body.brand_id,
          name: body.name.trim(),
          slug,
          description: body.description || null,
          image_url: body.image_url || null,
          display_order: Number(body.display_order ?? 100),
          is_active: body.is_active !== false,
        })
        .select('*, brands(id, name, slug)')
        .single()

      if (error) {
        if (error.code === 'PGRST205') {
          if (Array.isArray(body.model_ids) && body.model_ids.length > 0) {
            await admin.from('device_models').update({ series: body.name.trim() }).in('id', body.model_ids)
          }
          return fail(res, 'Apply migration 0007_series_catalogue_and_booking_sync.sql in Supabase SQL Editor to enable normalized series records.', 409)
        }
        return fail(res, error.message, 500)
      }
      if (Array.isArray(body.model_ids) && body.model_ids.length > 0) {
        await admin.from('device_models').update({ series: data.name, series_id: data.id }).in('id', body.model_ids)
      }
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'SERIES_CREATED', entityType: 'device_series', entityId: data.id, afterState: data, ipAddress: ip })
      return ok(res, data, 201)
    }

    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'catalogue.edit')) return true
      const body = await readJsonBody(req)
      if (!body?.id) return fail(res, 'Series id is required.', 400)
      if (String(body.id).includes('::') && body.name) {
        const [brandId, oldName] = String(body.id).split('::')
        await admin.from('device_models').update({ series: body.name.trim() }).eq('brand_id', brandId).eq('series', oldName)
        return ok(res, { id: `${brandId}::${body.name.trim()}`, name: body.name.trim() })
      }
      const patch = {}
      if (body.name !== undefined) patch.name = String(body.name).trim()
      if (body.description !== undefined) patch.description = body.description
      if (body.image_url !== undefined) patch.image_url = body.image_url || null
      if (body.display_order !== undefined) patch.display_order = Number(body.display_order)
      if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active)
      const { data, error } = await admin.from('device_series').update(patch).eq('id', body.id).select('*').single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data)
    }
  }

  // --------------------------------------------------------------------------
  // 4. MOBILE MODELS CRUD
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/models') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'catalogue.view')) return true
      const search = sanitizePostgrestSearch(searchParams.get('search'))
      const brandId = searchParams.get('brandId')
      const showArchived = searchParams.get('archived') === 'true'
      let q = admin
        .from('device_models')
        .select('*, brands(id, name, slug), device_variants(id, is_active, deleted_at, base_price)')
        .order('is_popular', { ascending: false })
        .order('name')
      if (!showArchived) q = q.is('deleted_at', null)
      if (brandId && isValidUuid(brandId)) q = q.eq('brand_id', brandId)
      if (search) q = q.ilike('name', `%${search}%`)
      const { data, error } = await q
      if (error) return fail(res, error.message, 500)
      const enriched = (data || []).map((m) => {
        const activeVars = (m.device_variants || []).filter((v) => !v.deleted_at)
        const prices = activeVars.map((v) => Number(v.base_price || 0)).filter((p) => p > 0)
        return {
          ...m,
          variant_count: activeVars.length,
          max_base_price: prices.length ? Math.max(...prices) : 0,
          device_variants: undefined,
        }
      })
      return ok(res, enriched)
    }

    if (method === 'POST') {
      if (!checkPerm(actor, res, 'catalogue.create')) return true
      const body = await readJsonBody(req)
      if (body?.action === 'duplicate' && body?.sourceId) {
        const { data: src } = await admin.from('device_models').select('*').eq('id', body.sourceId).single()
        if (!src) return fail(res, 'Source model not found.', 404)
        const newName = body.name?.trim() || `${src.name} (Copy)`
        const newSlug = slugify(`${newName}-${Date.now().toString(36).slice(-4)}`)
        const { data: copy, error } = await admin
          .from('device_models')
          .insert({
            brand_id: src.brand_id,
            name: newName,
            slug: newSlug,
            series: src.series,
            release_year: src.release_year,
            image_url: src.image_url,
            has_face_id: src.has_face_id,
            has_fingerprint: src.has_fingerprint,
            is_popular: false,
            is_active: false,
            metadata: src.metadata || {},
          })
          .select('*, brands(id, name, slug)')
          .single()
        if (error) return fail(res, error.message, 500)
        await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'MODEL_DUPLICATED', entityType: 'device_models', entityId: copy.id, afterState: { sourceId: src.id, newName }, ipAddress: ip })
        return ok(res, copy, 201)
      }

      if (!body?.brand_id || !body?.name?.trim()) return fail(res, 'Brand and model name are required.', 400)
      const slug = slugify(body.slug || body.name)
      const { data, error } = await admin
        .from('device_models')
        .insert({
          brand_id: body.brand_id,
          name: body.name.trim(),
          slug,
          series: body.series || null,
          release_year: body.release_year ? Number(body.release_year) : null,
          image_url: body.image_url || null,
          has_face_id: Boolean(body.has_face_id),
          has_fingerprint: body.has_fingerprint !== false,
          is_popular: Boolean(body.is_popular),
          is_active: body.is_active !== false,
          metadata: body.metadata || {},
        })
        .select('*, brands(id, name, slug)')
        .single()
      if (error) return fail(res, error.code === '23505' ? 'Model name or slug already exists.' : error.message, error.code === '23505' ? 409 : 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'MODEL_CREATED', entityType: 'device_models', entityId: data.id, afterState: data, ipAddress: ip })
      return ok(res, data, 201)
    }

    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'catalogue.edit')) return true
      const body = await readJsonBody(req)
      if (!body?.id || !isValidUuid(body.id)) return fail(res, 'Valid model id is required.', 400)
      const patch = {}
      for (const k of ['brand_id', 'name', 'series', 'image_url', 'has_face_id', 'has_fingerprint', 'is_popular', 'is_active', 'metadata']) {
        if (body[k] !== undefined) patch[k] = body[k]
      }
      if (body.slug !== undefined) patch.slug = slugify(body.slug)
      if (body.release_year !== undefined) patch.release_year = body.release_year ? Number(body.release_year) : null
      if (body.restore === true) patch.deleted_at = null
      const { data, error } = await admin.from('device_models').update(patch).eq('id', body.id).select('*, brands(id, name, slug)').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'MODEL_UPDATED', entityType: 'device_models', entityId: body.id, afterState: patch, ipAddress: ip })
      return ok(res, data)
    }

    if (method === 'DELETE') {
      if (!checkPerm(actor, res, ['catalogue.delete', 'catalogue.edit'])) return true
      const id = searchParams.get('id')
      if (!id || !isValidUuid(id)) return fail(res, 'Valid model id required.', 400)
      const { error } = await admin.from('device_models').update({ deleted_at: new Date().toISOString(), is_active: false }).eq('id', id)
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'MODEL_ARCHIVED', entityType: 'device_models', entityId: id, ipAddress: ip })
      return ok(res, { archived: true })
    }
  }

  // --------------------------------------------------------------------------
  // 5. DEVICE VARIANTS CRUD (Sanitized search!)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/variants') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'catalogue.view')) return true
      const modelId = searchParams.get('modelId')
      const brandId = searchParams.get('brandId')
      const search = sanitizePostgrestSearch(searchParams.get('search'))
      let q = admin
        .from('device_variants')
        .select('*, device_models!inner(id, name, brand_id, series, brands(id, name))')
        .is('deleted_at', null)
        .order('storage_gb')
      if (modelId && isValidUuid(modelId)) q = q.eq('model_id', modelId)
      if (brandId && isValidUuid(brandId)) q = q.eq('device_models.brand_id', brandId)
      if (search) q = q.or(`sku.ilike.%${search}%,label.ilike.%${search}%`)
      const { data, error } = await q
      if (error) return fail(res, error.message, 500)
      return ok(res, data || [])
    }

    if (method === 'POST') {
      if (!checkPerm(actor, res, 'catalogue.create')) return true
      const body = await readJsonBody(req)
      if (body?.action === 'bulk_price' && Array.isArray(body.updates)) {
        let updated = 0
        for (const u of body.updates) {
          if (!u.id && !u.sku) continue
          const basePrice = Number(u.base_price)
          if (!Number.isFinite(basePrice) || basePrice < 0) continue
          const patch = { base_price: basePrice }
          if (u.min_price !== undefined) patch.min_price = Number(u.min_price)
          const q = u.id
            ? admin.from('device_variants').update(patch).eq('id', u.id)
            : admin.from('device_variants').update(patch).eq('sku', String(u.sku).toUpperCase())
          const { error } = await q
          if (!error) updated += 1
        }
        await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'VARIANT_BULK_PRICE_UPDATE', entityType: 'device_variants', afterState: { updated }, ipAddress: ip })
        return ok(res, { updated })
      }

      if (!body?.model_id || !body?.sku || !body?.storage_gb) return fail(res, 'Model, SKU, and storage GB are required.', 400)
      const { data, error } = await admin
        .from('device_variants')
        .insert({
          model_id: body.model_id,
          sku: String(body.sku).trim().toUpperCase(),
          ram_gb: body.ram_gb ? Number(body.ram_gb) : null,
          storage_gb: Number(body.storage_gb),
          label: body.label?.trim() || `${body.ram_gb ? body.ram_gb + ' GB RAM / ' : ''}${body.storage_gb === 1024 ? '1 TB' : body.storage_gb + ' GB'}`,
          base_price: Number(body.base_price || 0),
          min_price: Number(body.min_price || 500),
          colours: body.colours || [],
          is_active: body.is_active !== false,
        })
        .select('*, device_models(id, name, brands(name))')
        .single()
      if (error) return fail(res, error.code === '23505' ? 'Variant SKU already exists.' : error.message, error.code === '23505' ? 409 : 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'VARIANT_CREATED', entityType: 'device_variants', entityId: data.id, afterState: data, ipAddress: ip })
      return ok(res, data, 201)
    }

    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'catalogue.edit')) return true
      const body = await readJsonBody(req)
      if (!body?.id || !isValidUuid(body.id)) return fail(res, 'Valid variant id required.', 400)
      const patch = {}
      for (const k of ['sku', 'ram_gb', 'storage_gb', 'label', 'base_price', 'min_price', 'is_active']) {
        if (body[k] !== undefined) patch[k] = body[k]
      }
      const { data, error } = await admin.from('device_variants').update(patch).eq('id', body.id).select('*, device_models(id, name, brands(name))').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'VARIANT_UPDATED', entityType: 'device_variants', entityId: body.id, afterState: patch, ipAddress: ip })
      return ok(res, data)
    }
  }

  // --------------------------------------------------------------------------
  // 6. ASSESSMENT QUESTIONS & OPTIONS CRUD
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/questions') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'catalogue.view')) return true
      const { data, error } = await admin
        .from('assessment_questions')
        .select('*, assessment_options(*)')
        .order('display_order')
      if (error) return fail(res, error.message, 500)
      return ok(res, (data || []).map((q) => ({ ...q, assessment_options: (q.assessment_options || []).sort((a, b) => a.display_order - b.display_order) })))
    }
    if (method === 'POST') {
      if (!checkPerm(actor, res, 'catalogue.create')) return true
      const body = await readJsonBody(req)
      if (body?.resource === 'option') {
        const { data, error } = await admin
          .from('assessment_options')
          .insert({
            question_id: body.question_id,
            code: slugify(body.code || body.label).replace(/-/g, '_'),
            label: body.label,
            description: body.description || '',
            deduction_type: body.deduction_type || 'percentage',
            deduction_value: Number(body.deduction_value || 0),
            display_order: Number(body.display_order ?? 100),
            is_active: true,
          })
          .select('*')
          .single()
        if (error) return fail(res, error.message, 500)
        return ok(res, data, 201)
      }
      const { data, error } = await admin
        .from('assessment_questions')
        .insert({
          code: slugify(body.code || body.question_text).replace(/-/g, '_'),
          category: body.category || 'display',
          step_group: body.step_group || 'functional',
          question_text: body.question_text,
          help_text: body.help_text || '',
          input_type: body.input_type || 'single_choice',
          display_order: Number(body.display_order ?? 100),
          is_required: body.is_required !== false,
          is_active: body.is_active !== false,
        })
        .select('*')
        .single()
      if (error) return fail(res, error.message, 500)
      return ok(res, data, 201)
    }
    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'catalogue.edit')) return true
      const body = await readJsonBody(req)
      const table = body?.resource === 'option' ? 'assessment_options' : 'assessment_questions'
      const { data, error } = await admin.from(table).update(body.payload).eq('id', body.id).select('*').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'ASSESSMENT_UPDATED', entityType: table, entityId: body.id, afterState: body.payload, ipAddress: ip })
      return ok(res, data)
    }
  }

  // --------------------------------------------------------------------------
  // 7. PRICING VERSIONS, RULES & VALUATION PREVIEW
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/pricing') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'pricing.view')) return true
      const [{ data: versions }, { data: rules }] = await Promise.all([
        admin.from('pricing_versions').select('*').order('version_number', { ascending: false }),
        admin.from('pricing_rules').select('*, brands(name), device_models(name), device_variants(label), assessment_options(label)').order('priority'),
      ])
      return ok(res, { versions: versions || [], rules: rules || [] })
    }
    if (method === 'POST') {
      const body = await readJsonBody(req)
      if (body?.action === 'preview') {
        if (!checkPerm(actor, res, 'pricing.view')) return true
        const [{ data: variant }, { data: questions }, { data: activeVersion }] = await Promise.all([
          admin.from('device_variants').select('id, model_id, base_price, min_price, device_models!inner(brand_id, name)').eq('id', body.variantId).single(),
          admin.from('assessment_questions').select('id, code, category, question_text, assessment_options(id, code, label, deduction_type, deduction_value)').eq('is_active', true),
          admin.from('pricing_versions').select('id').eq('status', 'active').maybeSingle(),
        ])
        if (!variant) return fail(res, 'Variant not found.', 404)
        const { data: rules } = activeVersion
          ? await admin.from('pricing_rules').select('*').eq('pricing_version_id', activeVersion.id).eq('is_active', true)
          : { data: [] }
        const val = calculateServerValuation({
          variant: { id: variant.id, model_id: variant.model_id, brand_id: variant.device_models.brand_id, base_price: variant.base_price, min_price: variant.min_price },
          questions: questions || [],
          pricingRules: rules || [],
          answers: body.answers || {},
        })
        return ok(res, val)
      }
      if (!checkPerm(actor, res, 'pricing.edit')) return true
      if (body?.action === 'create_rule') {
        const { data, error } = await admin.from('pricing_rules').insert({
          pricing_version_id: body.pricing_version_id,
          brand_id: body.brand_id || null,
          model_id: body.model_id || null,
          variant_id: body.variant_id || null,
          question_id: body.question_id || null,
          option_id: body.option_id || null,
          rule_type: body.rule_type,
          adjustment_type: body.adjustment_type,
          adjustment_value: Number(body.adjustment_value),
          priority: Number(body.priority ?? 100),
          created_by: actor.user.id,
        }).select('*').single()
        if (error) return fail(res, error.message, 500)
        return ok(res, data, 201)
      }
      const { data: latest } = await admin.from('pricing_versions').select('version_number').order('version_number', { ascending: false }).limit(1).maybeSingle()
      const { data, error } = await admin.from('pricing_versions').insert({
        version_number: (latest?.version_number || 0) + 1,
        name: body.name,
        notes: body.notes || '',
        status: 'draft',
        created_by: actor.user.id,
      }).select('*').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'PRICING_VERSION_CREATED', entityType: 'pricing_versions', entityId: data.id, afterState: data, ipAddress: ip })
      return ok(res, data, 201)
    }
    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'pricing.approve')) return true
      const body = await readJsonBody(req)
      const now = new Date().toISOString()
      await admin.from('pricing_versions').update({ status: 'archived', effective_to: now }).eq('status', 'active')
      const { data, error } = await admin.from('pricing_versions').update({ status: 'active', effective_from: now, activated_by: actor.user.id, activated_at: now }).eq('id', body.versionId).select('*').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'PRICING_VERSION_ACTIVATED', entityType: 'pricing_versions', entityId: body.versionId, afterState: data, ipAddress: ip })
      return ok(res, data)
    }
  }

  // --------------------------------------------------------------------------
  // 8. SERVICE NETWORK (States, Districts, Cities, Pincodes, Pickup Slots)
  // --------------------------------------------------------------------------
  if (pathname === '/api/admin/locations') {
    if (method === 'GET') {
      if (!checkPerm(actor, res, 'locations.view')) return true
      const [{ data: states }, { data: districts }, { data: cities }, { data: pincodes }, { data: slots }] = await Promise.all([
        admin.from('states').select('*').order('name'),
        admin.from('districts').select('*, states(name)').order('launch_order').order('name'),
        admin.from('cities').select('*, districts(name)').order('name'),
        admin.from('pincodes').select('*, cities(name), districts(name)').order('code'),
        admin.from('pickup_slots').select('*, cities(name)').order('start_time'),
      ])
      const seenSlots = new Set()
      const uniqueSlots = (slots || []).filter((s) => {
        const k = `${s.city_id || 'global'}:${s.label}`
        if (seenSlots.has(k)) return false
        seenSlots.add(k)
        return true
      })
      return ok(res, {
        states: states || [],
        districts: districts || [],
        cities: cities || [],
        pincodes: pincodes || [],
        slots: uniqueSlots,
      })
    }

    if (method === 'POST') {
      if (!checkPerm(actor, res, 'locations.manage')) return true
      const body = await readJsonBody(req)
      if (body?.resource === 'bulk_pincodes' && Array.isArray(body.rows)) {
        let imported = 0
        const skipped = []
        for (const r of body.rows) {
          const code = String(r.code || '').trim()
          if (!/^[0-9]{6}$/.test(code) || !r.city_id || !r.district_id) {
            skipped.push(code || 'invalid')
            continue
          }
          const { error } = await admin.from('pincodes').upsert(
            {
              code,
              city_id: r.city_id,
              district_id: r.district_id,
              area_name: r.area_name || code,
              is_serviceable: r.is_serviceable !== false,
            },
            { onConflict: 'code' }
          )
          if (!error) imported += 1
          else skipped.push(code)
        }
        await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: 'PINCODES_BULK_IMPORTED', entityType: 'pincodes', afterState: { imported, skippedCount: skipped.length }, ipAddress: ip })
        return ok(res, { imported, skipped }, 201)
      }

      if (body?.resource === 'bulk_toggle_pincodes' && Array.isArray(body.ids)) {
        const { error } = await admin.from('pincodes').update({ is_serviceable: Boolean(body.is_serviceable) }).in('id', body.ids)
        if (error) return fail(res, error.message, 500)
        return ok(res, { updated: body.ids.length })
      }

      const tableMap = { states: 'states', districts: 'districts', cities: 'cities', pincodes: 'pincodes', slots: 'pickup_slots' }
      const table = tableMap[body?.resource]
      if (!table || !body.payload) return fail(res, 'Valid resource and payload required.', 400)
      if (body.resource === 'pincodes' && !/^[0-9]{6}$/.test(String(body.payload.code || ''))) {
        return fail(res, 'Indian pincode must be exactly 6 digits.', 400)
      }
      const { data, error } = await admin.from(table).insert(body.payload).select('*').single()
      if (error) return fail(res, error.code === '23505' ? 'Record already exists (duplicate).' : error.message, error.code === '23505' ? 409 : 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: `LOCATION_CREATE_${body.resource.toUpperCase()}`, entityType: table, entityId: data.id, afterState: data, ipAddress: ip })
      return ok(res, data, 201)
    }

    if (method === 'PATCH') {
      if (!checkPerm(actor, res, 'locations.manage')) return true
      const body = await readJsonBody(req)
      const tableMap = { states: 'states', districts: 'districts', cities: 'cities', pincodes: 'pincodes', slots: 'pickup_slots' }
      const table = tableMap[body?.resource]
      if (!table || !body?.id || !body?.payload) return fail(res, 'resource, id, and payload required.', 400)
      const { data, error } = await admin.from(table).update(body.payload).eq('id', body.id).select('*').single()
      if (error) return fail(res, error.message, 500)
      await recordAudit({ actorId: actor.user.id, actorRole: actor.roles[0], action: `LOCATION_UPDATE_${body.resource.toUpperCase()}`, entityType: table, entityId: body.id, afterState: body.payload, ipAddress: ip })
      return ok(res, data)
    }
  }

  return false
}
