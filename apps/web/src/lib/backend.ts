import { createClient } from '@supabase/supabase-js'

/**
 * Online these are the Supabase project's address and its publishable key. Left empty, the site talks to its
 * own address, where `npm run dev` runs a stand-in for Supabase.
 */
const url: string = import.meta.env?.VITE_SUPABASE_URL || globalThis.location?.origin || 'http://localhost'
const key: string = import.meta.env?.VITE_SUPABASE_KEY || 'local'

// Left behind by an older way of signing in. It opens nothing now.
try {
  localStorage.removeItem('tango.token')
} catch {
  // Storage is blocked or missing, so there is nothing to tidy.
}

export const db = createClient(url, key, {
  // A place of its own for the login, so signing out here doesn't sign anyone out of another app on the same site.
  auth: { storageKey: 'tango.auth', detectSessionInUrl: false },
  // `keepalive` lets the last save finish while the page is closing.
  global: { fetch: (input, init) => fetch(input, { ...init, keepalive: true }) },
})
