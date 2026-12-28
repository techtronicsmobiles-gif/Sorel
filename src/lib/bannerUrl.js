export function bannerUrl(value, origin = window.location.origin) {
  const text = value?.trim()
  if (!text) return ''
  try {
    const url = new URL(text, origin + '/')
    if (!['https:', 'http:'].includes(url.protocol)) return ''
    return url.origin === origin && !url.pathname.startsWith('//')
      ? url.pathname + url.search + url.hash
      : url.href
  } catch {
    return ''
  }
}
