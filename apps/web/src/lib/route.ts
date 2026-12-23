import { useSyncExternalStore } from 'react'

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}

/** Hash routes, so refresh and the back button work with no server rules. */
export const useRoute = () => useSyncExternalStore(subscribe, () => window.location.hash.slice(1) || '/')

export const goTo = (path: string) => {
  window.location.hash = path
}
