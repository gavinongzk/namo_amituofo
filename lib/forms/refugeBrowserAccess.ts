const storageKey = 'refuge-registration:v1:browser-key'

export function getRefugeBrowserKey(create = false): string | null {
  try {
    const storedKey = localStorage.getItem(storageKey)
    if (storedKey || !create) return storedKey

    const bytes = crypto.getRandomValues(new Uint8Array(32))
    const key = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
    localStorage.setItem(storageKey, key)
    return key
  } catch {
    return null
  }
}
