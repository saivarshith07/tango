export const EMPTY = 0
export const SUN = 1
export const MOON = 2

export type Mark = typeof SUN | typeof MOON
export type Cell = typeof EMPTY | Mark
export type Board = Cell[]

/** A sign between two neighbouring cells: `=` when `same`, `×` otherwise. */
export type Edge = { a: number; b: number; same: boolean }

export type Puzzle = { size: number; givens: Board; edges: Edge[] }

export type GameStatus = 'playing' | 'solved'

export type Run = { ms: number; hints: number }

export type Game = {
  key: string
  board: Board
  elapsedMs: number
  hintsUsed: number
  status: GameStatus
  /** The fastest finished run, kept when a level is played again. */
  best: Run | null
}

export type Overview = {
  daily: { key: string; number: number; status: GameStatus | 'new'; elapsedMs: number }
  /** One past the highest solved level, or where the player chose to start. */
  level: number
  /** Where the player chose to start. Unsolved levels below it are shown as done. */
  startLevel: number
  /** Unsolved levels below `level`, left behind by starting at a harder one. */
  skipped: number[]
  streak: { current: number; best: number }
}

export type Player = { email: string; name: string | null; admin: boolean }

export type Friend = {
  email: string
  name: string | null
  joined: boolean
  admin: boolean
  /** The level they are on, once they have joined. */
  level: number | null
  /** How many puzzles they have solved. */
  solved: number
  /** When they last played, as a timestamp, or null if they never have. */
  lastPlayed: string | null
}

export type Score = Run & { rank: number; name: string; you: boolean }

/** Fastest first, out of `players` who finished. `you` is there even when you're below the top of the list. */
export type Scores = { top: Score[]; you: Score | null; players: number }

export const opposite = (mark: Mark): Mark => (mark === SUN ? MOON : SUN)
