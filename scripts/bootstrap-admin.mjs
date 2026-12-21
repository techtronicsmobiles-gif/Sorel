/**
 * SOREĽ Secure Super Admin Bootstrap Procedure (Idempotent)
 *
 * Uses SUPABASE_URL + SUPABASE_SECRET_KEY from .env.local / environment.
 * Reads admin email/password from BOOTSTRAP_SUPER_ADMIN_* env vars or prompts
 * interactively in the terminal. Never prints passwords or hardcodes secrets.
 */
import readline from 'readline'
import { createClient } from '@supabase/supabase-js'
import { getServerSupabaseConfig, loadEnv, validateServerEnv } from '../api/_lib/env.js'

loadEnv()
const { url: supabaseUrl, secretKey } = getServerSupabaseConfig()

/**
 * Returns an array of missing password requirements (empty array = strong password).
 */
export function getPasswordValidationErrors(pw) {
  const errors = []
  if (!pw || pw.length < 14) errors.push('at least 14 characters')
  if (!/[A-Z]/.test(pw || '')) errors.push('at least one uppercase letter (A-Z)')
  if (!/[a-z]/.test(pw || '')) errors.push('at least one lowercase letter (a-z)')
  if (!/[0-9]/.test(pw || '')) errors.push('at least one number (0-9)')
  if (!/[^A-Za-z0-9]/.test(pw || '')) errors.push('at least one special character (e.g. !@#$%^&*)')
  return errors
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
      if (!password) password = await promptQuestion(rl, 'Strong Password (min 14 chars, upper/lower/number/symbol): ')
    } finally {
      rl.close()
    }
  }

  return { email: email.trim(), password, fullName: fullName.trim() || 'SOREĽ Super Admin' }
}

function formatDbError(context, error) {
  if (!error) return `${context}: Unknown error`
  if (error.code === '42501') {
    return (
      `${context}: Permission denied (PostgreSQL 42501) on table.\n` +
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

async function findExistingAuthUserByEmail(supabase, email) {
  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) return null
  return (data?.users || []).find((u) => (u.email || '').toLowerCase() === email.toLowerCase()) || null
}

async function bootstrap() {
  if (!supabaseUrl || !secretKey) {
    console.error('Missing Supabase credentials:')
    for (const p of validateServerEnv()) console.error(' -', p)
    process.exit(1)
  }

  const supabase = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // 1. Verify super_admin role exists BEFORE prompting for password
  const { data: role, error: roleError } = await supabase
    .from('roles')
    .select('id, code, name')
    .eq('code', 'super_admin')
    .maybeSingle()

  if (roleError) {
    throw new Error(formatDbError('Failed to query roles table', roleError))
  }
  if (!role) {
    throw new Error(
      'super_admin role not found in public.roles.\n' +
      'Run supabase/seed.sql in the Supabase SQL Editor first to create initial roles and permissions.'
    )
  }

  // 2. Resolve and validate Super Admin credentials (never logs password)
  const { email, password, fullName } = await resolveAdminInputs()

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('A valid Super Admin email address is required.')
  }

  const pwErrors = getPasswordValidationErrors(password)
  if (pwErrors.length > 0) {
    throw new Error(
      'Password does not meet security requirements. Missing:\n  - ' + pwErrors.join('\n  - ')
    )
  }

  // 3. Create or reuse existing Auth user safely (idempotent)
  let userId = null
  let createdNew = false
  const existingUser = await findExistingAuthUserByEmail(supabase, email)

  if (existingUser) {
    userId = existingUser.id
    console.log(`Auth account for ${email} already exists (${userId}). Ensuring profile & super_admin role...`)
  } else {
    const { data: created, error: createError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, user_type: 'employee' },
    })
    if (createError) {
      throw new Error(`Failed to create auth user: ${createError.message}`)
    }
    userId = created.user.id
    createdNew = true
  }

  // 4. Upsert employee profile
  const { error: profileError } = await supabase.from('profiles').upsert({
    id: userId,
    full_name: fullName,
    email,
    user_type: 'employee',
    mfa_enforced: true,
    is_active: true,
  })
  if (profileError) throw new Error(formatDbError('Failed to upsert profile', profileError))

  // 5. Assign super_admin role idempotently
  const { error: assignError } = await supabase
    .from('user_roles')
    .upsert(
      { user_id: userId, role_id: role.id, is_active: true },
      { onConflict: 'user_id,role_id' }
    )
  if (assignError) throw new Error(formatDbError('Failed to assign super_admin role', assignError))

  // 6. Audit log (never includes password)
  const { error: auditErr } = await supabase.from('audit_logs').insert({
    actor_id: userId,
    actor_role: 'super_admin',
    action: createdNew ? 'BOOTSTRAP_SUPER_ADMIN' : 'VERIFY_SUPER_ADMIN_BOOTSTRAP',
    entity_type: 'profiles',
    entity_id: userId,
    after_state: { email, role: 'super_admin', mfa_enforced: true },
  })
  if (auditErr) {
    console.warn(`Warning: Could not write audit log (${auditErr.message}).`)
  }

  console.log(
    createdNew
      ? `Super Admin created successfully for ${email} (${userId}).`
      : `Super Admin account verified and role confirmed for ${email} (${userId}).`
  )
  console.log('IMPORTANT: Unset any BOOTSTRAP_SUPER_ADMIN_* env vars and enroll MFA on first login.')
}

bootstrap().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})
