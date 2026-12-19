import { createClient } from '@supabase/supabase-js'

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim()
const supabasePublishableKey = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim()

export function isSupabaseClientConfigured() {
  if (!supabaseUrl || !supabasePublishableKey) return false
  if (supabaseUrl.includes('your-project-ref')) return false
  if (supabasePublishableKey.startsWith('sb_secret_')) {
    console.error('[SOREĽ Security] Refusing to initialize browser client with a secret key.')
    return false
  }
  return true
}

let browserClient = null

export function getSupabaseClient() {
  if (!isSupabaseClientConfigured()) return null
  if (!browserClient) {
    browserClient = createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  }
  return browserClient
}

export async function getAccessToken() {
  const client = getSupabaseClient()
  if (!client) return null
  const { data } = await client.auth.getSession()
  return data?.session?.access_token || null
}
