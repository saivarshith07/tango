import { generatePuzzle, type Difficulty } from './generator.ts'
import type { Puzzle } from './types.ts'

/** Daily puzzle No. 1. */
const FIRST_DAY = '2026-12-23'
const DAY_MS = 86_400_000

/** The highest level `parseKey` accepts. */
export const LAST_LEVEL = 99_999

export type PuzzleRef = { kind: 'daily'; date: string } | { kind: 'level'; level: number }

export const dailyKey = (date: string) => `daily:${date}`
export const levelKey = (level: number) => `level:${level}`

export function parseKey(key: string): PuzzleRef | null {
  const level = /^level:([1-9]\d{0,4})$/.exec(key)
  if (level) return { kind: 'level', level: Number(level[1]) }
  const daily = /^daily:(\d{4}-\d{2}-\d{2})$/.exec(key)
  if (daily && isDate(daily[1])) return { kind: 'daily', date: daily[1] }
  return null
}

export function isDate(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(time) && new Date(time).toISOString().startsWith(text)
}

/** Whole days since 1970, so dates can be compared without time zones. */
export const dayIndex = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS

export const dailyNumber = (date: string) => dayIndex(date) - dayIndex(FIRST_DAY) + 1

export function difficultyOf(ref: PuzzleRef): Difficulty {
  if (ref.kind === 'level') return ref.level <= 10 ? 'easy' : ref.level <= 30 ? 'medium' : 'hard'
  const weekday = new Date(`${ref.date}T00:00:00Z`).getUTCDay()
  if (weekday === 1 || weekday === 2) return 'easy'
  return weekday === 0 || weekday === 6 ? 'hard' : 'medium'
}

export function puzzleFor(ref: PuzzleRef): Puzzle {
  const seed = ref.kind === 'level' ? levelKey(ref.level) : dailyKey(ref.date)
  return generatePuzzle(seed, difficultyOf(ref))
}
