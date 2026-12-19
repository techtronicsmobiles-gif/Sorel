/**
 * SOREĽ Secure Super Admin Bootstrap Procedure
 *
 * Uses SUPABASE_URL + SUPABASE_SECRET_KEY from .env.local / environment.
 * Reads admin email/password from BOOTSTRAP_SUPER_ADMIN_* env vars or prompts
 * interactively in the terminal. Never hardcodes credentials.
 */
import readline from 'readline'
import { createClient } from '@supabase/supabase-js'
import { getServerSupabaseConfig, loadEnv, validateServerEnv } from '../api/_lib/env.js'

loadEnv()
const { url: supabaseUrl, secretKey } = getServerSupabaseConfig()

function isStrongPassword(pw) {
  if (!pw || pw.length < 14) return false
  return /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /[0-9]/.test(pw) && /[^A-Za-z0-9]/.test(pw)
}

function promptQuestion(rl, question) {
  return new Promise((resolve) => rl.question(question, (ans) => resolve(ans.trim())))
}

async function resolveAdminInputs() {
  let email = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL || ''
  let password = process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD || ''
  let fullName = process.env.BOOTSTRAP_SUPER_ADMIN_NAME || ''

  if ((!email || !password) && process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    try {
      if (!email) email = await promptQuestion(rl, 'Super Admin Email: ')
      if (!fullName) fullName = (await promptQuestion(rl, 'Full Name [SOREĽ Super Admin]: ')) || 'SOREĽ Super Admin'
      if (!password) password = await promptQuestion(rl, 'Strong Password (min 14 chars, upper/lower/digit/symbol): ')
    } finally {
      rl.close()
    }
  }

  return { email, password, fullName: fullName || 'SOREĽ Super Admin' }
}

if (!supabaseUrl || !secretKey) {
  console.error('Missing Supabase credentials:')
  for (const p of validateServerEnv()) console.error(' -', p)
  process.exit(1)
}

const supabase = createClient(supabaseUrl, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

async function bootstrap() {
  const { email, password, fullName } = await resolveAdminInputs()

  if (!email || !password) {
    console.error('Provide BOOTSTRAP_SUPER_ADMIN_EMAIL and BOOTSTRAP_SUPER_ADMIN_PASSWORD or run interactively.')
    process.exit(1)
  }

  if (!isStrongPassword(password)) {
    console.error(
      'Password rejected: must be at least 14 characters with uppercase, lowercase, number, and symbol.'
    )
    process.exit(1)
  }

  const { data: role, error: roleError } = await supabase
    .from('roles')
    .select('id')
    .eq('code', 'super_admin')
    .single()

  if (roleError || !role) {
    throw new Error('super_admin role not found. Apply SQL migrations and supabase/seed.sql first.')
  }

  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, user_type: 'employee' },
  })

  if (createError) {
    throw new Error(`Failed to create auth user: ${createError.message}`)
  }

  const userId = created.user.id

  const { error: profileError } = await supabase.from('profiles').upsert({
    id: userId,
    full_name: fullName,
    email,
    user_type: 'employee',
    mfa_enforced: true,
    is_active: true,
  })
  if (profileError) throw new Error(`Failed to upsert profile: ${profileError.message}`)

  const { error: assignError } = await supabase
    .from('user_roles')
    .upsert({ user_id: userId, role_id: role.id, is_active: true }, { onConflict: 'user_id,role_id' })
  if (assignError) throw new Error(`Failed to assign super_admin role: ${assignError.message}`)

  await supabase.from('audit_logs').insert({
    actor_id: userId,
    actor_role: 'super_admin',
    action: 'BOOTSTRAP_SUPER_ADMIN',
    entity_type: 'profiles',
    entity_id: userId,
    after_state: { email, role: 'super_admin', mfa_enforced: true },
  })

  console.log(`Super Admin bootstrapped successfully for ${email} (${userId}).`)
  console.log('IMPORTANT: Unset BOOTSTRAP_SUPER_ADMIN_* variables and enroll MFA on first login.')
}

bootstrap().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
