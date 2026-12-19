import crypto from 'crypto'

/**
 * Generates signed upload parameters for Cloudinary (approved public catalogue images only).
 * Sensitive inspection photos must NEVER be uploaded to Cloudinary; they go to
 * private Supabase Storage with short-lived signed URLs.
 */
export function createCloudinaryUploadSignature({ folder } = {}) {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
  const apiKey = process.env.CLOUDINARY_API_KEY
  const apiSecret = process.env.CLOUDINARY_API_SECRET

  if (!cloudName || !apiKey || !apiSecret) {
    return { configured: false }
  }

  const timestamp = Math.floor(Date.now() / 1000)
  const targetFolder = folder || process.env.CLOUDINARY_UPLOAD_FOLDER || 'sorel/catalogue'
  const paramsToSign = `folder=${targetFolder}&timestamp=${timestamp}${apiSecret}`
  const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex')

  return {
    configured: true,
    cloudName,
    apiKey,
    timestamp,
    folder: targetFolder,
    signature,
  }
}
