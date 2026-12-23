import { LAST_LEVEL, dailyKey, dailyNumber, dayIndex, parseKey } from './catalog.ts'
import type { GameStatus, Overview } from './types.ts'

/** What the backend keeps about a player. The home page is worked out from it, so the two can't drift apart. */
export type PlayerProgress = {
  /** Keys of every puzzle the player has ever solved. */
  solved: string[]
  startLevel: number
  daily: { status: GameStatus; elapsedMs: number } | null
}

export function overviewOf({ solved, startLevel, daily }: PlayerProgress, today: string): Overview {
  const refs = solved.map(parseKey)
  const levels = new Set(refs.flatMap((ref) => (ref?.kind === 'level' ? [ref.level] : [])))
  const days = refs.flatMap((ref) => (ref?.kind === 'daily' ? [dayIndex(ref.date)] : []))
  const level = Math.min(Math.max(startLevel, Math.max(0, ...levels) + 1), LAST_LEVEL)
  return {
    daily: { key: dailyKey(today), number: dailyNumber(today), status: daily?.status ?? 'new', elapsedMs: daily?.elapsedMs ?? 0 },
    level,
    startLevel,
    skipped: Array.from({ length: level - 1 }, (_, i) => i + 1).filter((n) => !levels.has(n)),
    streak: streaks(days, dayIndex(today)),
  }
}

/** The current streak survives until the end of the day after the last solve. */
export function streaks(days: number[], today: number): Overview['streak'] {
  let best = 0
  let run = 0
  let previous = Number.NaN
  for (const day of [...days].sort((a, b) => a - b)) {
    run = day === previous + 1 ? run + 1 : 1
    best = Math.max(best, run)
    previous = day
  }
  return { current: previous >= today - 1 ? run : 0, best }
}
