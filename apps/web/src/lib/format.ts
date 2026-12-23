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
