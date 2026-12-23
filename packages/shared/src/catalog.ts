import { generatePuzzle, type Difficulty } from './generator.ts'
import type { Overview, Puzzle } from './types.ts'

/** Daily puzzle No. 1. */
const FIRST_DAY = '2026-12-23'
const DAY_MS = 86_400_000

/** The highest level `parseKey` accepts. */
export const LAST_LEVEL = 99_999

/** Where each difficulty begins. These levels are always open, so nobody has to start with the easy ones. */
export const FIRST_LEVEL: Record<Difficulty, number> = { easy: 1, medium: 11, hard: 31 }
export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const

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
  if (ref.kind === 'level') return ref.level < FIRST_LEVEL.medium ? 'easy' : ref.level < FIRST_LEVEL.hard ? 'medium' : 'hard'
  const weekday = new Date(`${ref.date}T00:00:00Z`).getUTCDay()
  if (weekday === 1 || weekday === 2) return 'easy'
  return weekday === 0 || weekday === 6 ? 'hard' : 'medium'
}

type Progress = Pick<Overview, 'level' | 'skipped'>

export const isOpen = (level: number, reached: number) => level <= reached || Object.values(FIRST_LEVEL).includes(level)

export type LevelState = 'current' | 'locked' | 'open' | 'solved' | 'passed'

/** How a level looks on the home page. `passed` is an unsolved level below where the player chose to start. */
export function levelState(level: number, { level: reached, skipped, startLevel }: Progress & Pick<Overview, 'startLevel'>): LevelState {
  if (level === reached) return 'current'
  if (!isOpen(level, reached)) return 'locked'
  if (level > reached) return 'open'
  if (!skipped.includes(level)) return 'solved'
  return level < startLevel ? 'passed' : 'open'
}

/** The level to play next at a difficulty, or null when all of its levels are solved. */
export function nextLevelAt(difficulty: Difficulty, { level, skipped }: Progress): number | null {
  const at = (n: number) => difficultyOf({ kind: 'level', level: n }) === difficulty
  const next = skipped.find(at) ?? Math.max(level, FIRST_LEVEL[difficulty])
  return at(next) ? next : null
}

/** After a level: the one that follows it, unless that one is solved already. */
export const levelAfter = (played: number, { level, skipped }: Progress) =>
  skipped.includes(played + 1) ? played + 1 : level

export function puzzleFor(ref: PuzzleRef): Puzzle {
  const seed = ref.kind === 'level' ? levelKey(ref.level) : dailyKey(ref.date)
  return generatePuzzle(seed, difficultyOf(ref))
}
