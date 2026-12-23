/** A first guess at a name: `asha.k+games@example.com` gives "Asha K". */
export function nameFromEmail(email: string): string {
  const words = email.split('@')[0].split('+')[0].split(/[._\-\d]+/).filter(Boolean)
  return words.map((word) => word[0].toUpperCase() + word.slice(1)).join(' ').slice(0, 24).trim()
}

export function formatTime(ms: number): string {
  const total = Math.floor(ms / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

export const hintsLabel = (hints: number) => (hints === 0 ? 'No hints' : `${hints} ${hints === 1 ? 'hint' : 'hints'}`)

/** Up to two letters for a player's picture: "Asha K" gives "AK". */
export function initialsOf(name: string): string {
  const words = name.split(' ').filter(Boolean)
  const ends = words.length > 1 ? [words[0], words.at(-1)!] : words
  return ends.map((word) => [...word][0].toUpperCase()).join('')
}

/** "today", "yesterday" or "5 days ago", by the calendar of whoever is looking. */
export function daysAgo(timestamp: string, now = new Date()): string {
  const dayOf = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  const days = dayOf(now) - dayOf(new Date(timestamp))
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}
