import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { apiRequest } from '../../services/api'

export const ToastContext = createContext({ push: () => {} })

export const AdminAuthContext = createContext(null)

export function useToast() {
  return useContext(ToastContext)
}

export function useAdminAuth() {
  return useContext(AdminAuthContext)
}

export function useAdminQuery(url) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)

  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    if (!url) return
    let active = true
    apiRequest(url)
      .then((res) => {
        if (!active) return
        setData(res)
        setError('')
      })
      .catch((err) => {
        if (!active) return
        setError(err.message || 'Failed to load data.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [url, tick])

  return { data, loading, error, reload }
}
