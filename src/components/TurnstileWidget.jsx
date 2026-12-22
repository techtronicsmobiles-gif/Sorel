import { useEffect, useRef } from 'react'

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script'
const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim()

/**
 * Lightweight, zero-dependency Cloudflare Turnstile widget.
 * Renders only when VITE_TURNSTILE_SITE_KEY is configured in the environment.
 */
export default function TurnstileWidget({ onToken, onExpire, resetSignal = 0 }) {
  const containerRef = useRef(null)
  const widgetIdRef = useRef(null)
  const callbacksRef = useRef({ onToken, onExpire })

  useEffect(() => {
    callbacksRef.current = { onToken, onExpire }
  }, [onToken, onExpire])

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) return undefined
    let active = true

    const renderWidget = () => {
      if (!active || !containerRef.current || !window.turnstile) return
      if (widgetIdRef.current !== null) {
        try {
          window.turnstile.remove(widgetIdRef.current)
        } catch {
          // Ignore stale widget handle
        }
        widgetIdRef.current = null
      }
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: SITE_KEY,
        theme: 'light',
        callback: (token) => callbacksRef.current.onToken?.(token),
        'expired-callback': () => {
          callbacksRef.current.onToken?.('')
          callbacksRef.current.onExpire?.()
        },
        'error-callback': () => {
          callbacksRef.current.onToken?.('')
        },
      })
    }

    if (window.turnstile) {
      renderWidget()
    } else {
      let script = document.getElementById(TURNSTILE_SCRIPT_ID)
      if (!script) {
        script = document.createElement('script')
        script.id = TURNSTILE_SCRIPT_ID
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
        script.async = true
        script.defer = true
        document.head.appendChild(script)
      }
      script.addEventListener('load', renderWidget)
      return () => {
        active = false
        script.removeEventListener('load', renderWidget)
        if (widgetIdRef.current !== null && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current)
          } catch {
            // Ignore cleanup error
          }
          widgetIdRef.current = null
        }
      }
    }

    return () => {
      active = false
      if (widgetIdRef.current !== null && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current)
        } catch {
          // Ignore cleanup error
        }
        widgetIdRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (resetSignal > 0 && widgetIdRef.current !== null && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current)
      } catch {
        // Ignore reset failure
      }
    }
  }, [resetSignal])

  if (!SITE_KEY) return null

  return (
    <div style={{ marginTop: 14 }} aria-label="Security verification">
      <div ref={containerRef} />
    </div>
  )
}
