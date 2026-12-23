import { useSyncExternalStore } from 'react'

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}

const currentRoute = () => window.location.hash.slice(1) || '/'

/** Hash routes, so refresh and the back button work with no server rules. */
export const useRoute = () => useSyncExternalStore(subscribe, currentRoute)

/** Tango opens on the levels page, unless the link is for another page. Replaces the entry, so Back still leaves. */
export const openOnLevels = () => {
  if (currentRoute() === '/') window.location.replace('#/levels')
}

/** Where the back arrow leads: a level goes back to the list of levels. `null` on the home page. */
export const backFrom = (route: string) => (route === '/' ? null : route.startsWith('/levels/') ? '/levels' : '/')

export const goTo = (path: string) => {
  window.location.hash = path
  window.scrollTo(0, 0)
}
