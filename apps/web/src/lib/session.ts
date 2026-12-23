const KEY = 'tango.token'

/** Used only when the browser blocks storage; the login then lasts until the page closes. */
let fallback: string | null = null

export function readToken(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return fallback
  }
}

export function storeToken(token: string | null) {
  fallback = token
  try {
    if (token) localStorage.setItem(KEY, token)
    else localStorage.removeItem(KEY)
  } catch {
    console.warn('This browser blocks storage, so you will have to sign in again next time.')
  }
}
