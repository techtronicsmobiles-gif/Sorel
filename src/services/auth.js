import { useSyncExternalStore } from 'react'
import { getSupabaseClient, isSupabaseClientConfigured } from '../lib/supabase/browser'
import { apiRequest } from './api'

let authState = {
  loading: true,
  configured: isSupabaseClientConfigured(),
  user: null,
  profile: null,
  isAdmin: false,
  isEmployee: false,
  roles: [],
  permissions: [],
}

const listeners = new Set()
let initialized = false

function emit(patch) {
  authState = { ...authState, ...patch }
  for (const fn of listeners) fn(authState)
}

export async function refreshAuthMe() {
  const client = getSupabaseClient()
  if (!client) {
    emit({ loading: false, configured: false, user: null, profile: null, isAdmin: false, isEmployee: false, roles: [], permissions: [] })
    return authState
  }

  const { data: { session } } = await client.auth.getSession()
  if (!session?.user) {
    emit({ loading: false, configured: true, user: null, profile: null, isAdmin: false, isEmployee: false, roles: [], permissions: [] })
    return authState
  }

  try {
    const me = await apiRequest('/api/auth/me')
    emit({
      loading: false,
      configured: true,
      user: session.user,
      profile: me?.profile || null,
      isAdmin: Boolean(me?.isAdmin),
      isEmployee: Boolean(me?.isEmployee),
      roles: me?.roles || [],
      permissions: me?.permissions || [],
    })
  } catch {
    emit({
      loading: false,
      configured: true,
      user: session.user,
      profile: {
        id: session.user.id,
        full_name: session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || 'Customer',
        email: session.user.email,
        phone: session.user.user_metadata?.phone || '',
      },
      isAdmin: false,
      isEmployee: false,
      roles: [],
      permissions: [],
    })
  }
  return authState
}

export function initAuthListener() {
  if (initialized) return
  initialized = true
  const client = getSupabaseClient()
  if (!client) {
    emit({ loading: false, configured: false })
    return
  }
  void refreshAuthMe()
  client.auth.onAuthStateChange((_event, session) => {
    if (!session?.user) {
      emit({
        loading: false,
        user: null,
        profile: null,
        isAdmin: false,
        isEmployee: false,
        roles: [],
        permissions: [],
      })
    } else {
      void refreshAuthMe()
    }
  })
}

function subscribeAuth(listener) {
  initAuthListener()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getAuthSnapshot() {
  return authState
}

export function useAuth() {
  return useSyncExternalStore(subscribeAuth, getAuthSnapshot, getAuthSnapshot)
}

function requireClient() {
  const client = getSupabaseClient()
  if (!client) {
    throw new Error('Authentication service is not configured. Please try again later.')
  }
  return client
}

export async function signInWithPassword({ email, password }) {
  const client = requireClient()
  const { data, error } = await client.auth.signInWithPassword({
    email: String(email || '').trim().toLowerCase(),
    password,
  })
  if (error) throw new Error(error.message || 'Invalid email or password.')
  await refreshAuthMe()
  return data
}

export async function signUpWithPassword({ email, password, fullName, phone }) {
  const client = requireClient()
  const cleanPhone = String(phone || '').replace(/^\+91/, '').replace(/\D/g, '')
  const { data, error } = await client.auth.signUp({
    email: String(email || '').trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/account` : undefined,
      data: {
        full_name: String(fullName || '').trim(),
        phone: cleanPhone || undefined,
        user_type: 'customer',
      },
    },
  })
  if (error) throw new Error(error.message || 'Could not create account.')
  if (data.session) {
    await refreshAuthMe()
    if (cleanPhone && fullName) {
      await apiRequest('/api/profile', {
        method: 'PATCH',
        body: { full_name: String(fullName).trim(), phone: cleanPhone },
      }).catch(() => {})
      await refreshAuthMe()
    }
  }
  return {
    user: data.user,
    session: data.session,
    needsEmailVerification: Boolean(data.user && !data.session),
  }
}

export async function sendEmailOtp({ email, fullName }) {
  const client = requireClient()
  const { error } = await client.auth.signInWithOtp({
    email: String(email || '').trim().toLowerCase(),
    options: {
      shouldCreateUser: true,
      emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/account` : undefined,
      data: fullName ? { full_name: String(fullName).trim(), user_type: 'customer' } : { user_type: 'customer' },
    },
  })
  if (error) throw new Error(error.message || 'Unable to send verification code.')
  return { sent: true }
}

export async function verifyEmailOtp({ email, token }) {
  const client = requireClient()
  const { data, error } = await client.auth.verifyOtp({
    email: String(email || '').trim().toLowerCase(),
    token: String(token || '').trim(),
    type: 'email',
  })
  if (error) throw new Error(error.message || 'Invalid or expired verification code.')
  await refreshAuthMe()
  return data
}

export async function requestPasswordReset({ email }) {
  const client = requireClient()
  const { error } = await client.auth.resetPasswordForEmail(
    String(email || '').trim().toLowerCase(),
    {
      redirectTo: typeof window !== 'undefined' ? `${window.location.origin}/login?mode=reset` : undefined,
    }
  )
  if (error) throw new Error(error.message || 'Could not send password reset link.')
  return { sent: true }
}

export async function updateAccountPassword({ password }) {
  const client = requireClient()
  const { error } = await client.auth.updateUser({ password })
  if (error) throw new Error(error.message || 'Could not update password.')
  return { updated: true }
}

export async function signOutAccount() {
  const client = getSupabaseClient()
  if (client) await client.auth.signOut()
  emit({
    loading: false,
    user: null,
    profile: null,
    isAdmin: false,
    isEmployee: false,
    roles: [],
    permissions: [],
  })
}
