import { useSyncExternalStore } from 'react'

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}

/** Hash routes, so refresh and the back button work with no server rules. */
export const useRoute = () => useSyncExternalStore(subscribe, () => window.location.hash.slice(1) || '/')

/** The levels page is home, so it has no back arrow. `/levels` is its old address. */
export const isHome = (route: string) => route === '/' || route === '/levels'

export const goTo = (path: string) => {
  window.location.hash = path
  window.scrollTo(0, 0)
}
