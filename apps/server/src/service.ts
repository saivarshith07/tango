import { LAST_LEVEL, dailyKey, dailyNumber, dayIndex, isOpen, parseKey, puzzleFor, type PuzzleRef } from '@tango/shared/catalog'
import { isSolved, respectsGivens } from '@tango/shared/rules'
import type { Board, Game, Overview, Puzzle, Run, Score, Scores } from '@tango/shared/types'
import { RequestError } from './errors.ts'
import type { GameRepository } from './games.ts'

export type SaveInput = { board: Board; elapsedMs: number; hintsUsed: number }
export type Who = { id: number; startLevel: number }
export type OpenGame = { puzzle: Puzzle; game: Game }

const TOP = 10

export class GameService {
  readonly #games: GameRepository
  readonly #now: () => Date

  constructor(games: GameRepository, now: () => Date = () => new Date()) {
    this.#games = games
    this.#now = now
  }

  async overview(player: Who, today: string): Promise<Overview> {
    this.#requireCurrentDay(today)
    const solved = (await this.#games.solvedKeys(player.id)).map(parseKey)
    const levels = solvedLevels(solved)
    const level = nextLevel(levels, player.startLevel)
    const days = solved.flatMap((ref) => (ref?.kind === 'daily' ? [dayIndex(ref.date)] : []))
    const key = dailyKey(today)
    const daily = await this.#games.find(player.id, key)
    return {
      daily: { key, number: dailyNumber(today), status: daily?.status ?? 'new', elapsedMs: daily?.elapsedMs ?? 0 },
      level,
      skipped: Array.from({ length: level - 1 }, (_, i) => i + 1).filter((n) => !levels.has(n)),
      streak: streaks(days, dayIndex(today)),
    }
  }

  async open(player: Who, key: string): Promise<OpenGame> {
    const { puzzle } = await this.#requirePlayable(player, key)
    return { puzzle, game: (await this.#games.find(player.id, key)) ?? newGame(key, puzzle, null) }
  }

  /** Decides for itself whether the board is solved. A solved game only changes through `replay`. */
  async save(player: Who, key: string, input: SaveInput): Promise<Game> {
    const { puzzle } = await this.#requirePlayable(player, key)
    const existing = await this.#games.find(player.id, key)
    if (existing?.status === 'solved') return existing
    if (input.board.length !== puzzle.givens.length || !respectsGivens(puzzle, input.board)) {
      throw new RequestError(400, 'That board does not belong to this puzzle.')
    }
    const solved = isSolved(puzzle, input.board)
    const elapsedMs = Math.max(input.elapsedMs, existing?.elapsedMs ?? 0)
    const hintsUsed = Math.max(input.hintsUsed, existing?.hintsUsed ?? 0)
    const game: Game = {
      key,
      board: input.board,
      elapsedMs,
      hintsUsed,
      status: solved ? 'solved' : 'playing',
      best: solved ? faster(existing?.best ?? null, { ms: elapsedMs, hints: hintsUsed }) : (existing?.best ?? null),
    }
    await this.#games.save(player.id, game)
    return game
  }

  /** Starts a solved level again and keeps the best time. Daily puzzles get one go. */
  async replay(player: Who, key: string): Promise<OpenGame> {
    const { ref, puzzle } = await this.#requirePlayable(player, key)
    if (ref.kind === 'daily') throw new RequestError(403, 'The daily puzzle can only be played once.')
    const existing = await this.#games.find(player.id, key)
    if (existing?.status !== 'solved') throw new RequestError(400, 'Finish this level before playing it again.')
    const game = newGame(key, puzzle, existing.best)
    await this.#games.restart(player.id, game)
    return { puzzle, game }
  }

  async scores(player: Who, key: string): Promise<Scores> {
    await this.#requirePlayable(player, key)
    const all = (await this.#games.bestRuns(key)).map(
      (run, i): Score => ({ rank: i + 1, name: run.name, ms: run.ms, hints: run.hints, you: run.playerId === player.id }),
    )
    return { top: all.slice(0, TOP), you: all.find((score) => score.you) ?? null, players: all.length }
  }

  async #requirePlayable(player: Who, key: string): Promise<{ ref: PuzzleRef; puzzle: Puzzle }> {
    const ref = parseKey(key)
    if (!ref) throw new RequestError(404, 'There is no such puzzle.')
    if (ref.kind === 'daily') this.#requireCurrentDay(ref.date)
    else if (!isOpen(ref.level, nextLevel(solvedLevels((await this.#games.solvedKeys(player.id)).map(parseKey)), player.startLevel))) {
      throw new RequestError(403, 'Finish the level before this one first.')
    }
    return { ref, puzzle: puzzleFor(ref) }
  }

  /** The player's "today" can be a day either side of UTC, depending on where they are. */
  #requireCurrentDay(date: string) {
    const utcToday = dayIndex(this.#now().toISOString().slice(0, 10))
    const day = dayIndex(date)
    if (Number.isNaN(day)) throw new RequestError(400, 'That is not a date.')
    if (Math.abs(day - utcToday) > 1) throw new RequestError(403, 'That daily puzzle is not open today.')
  }
}

const solvedLevels = (solved: (PuzzleRef | null)[]) =>
  new Set(solved.flatMap((ref) => (ref?.kind === 'level' ? [ref.level] : [])))

/** A player who said they know the game starts further on. */
const nextLevel = (solved: Set<number>, startLevel: number) =>
  Math.min(Math.max(startLevel, Math.max(0, ...solved) + 1), LAST_LEVEL)

const newGame = (key: string, puzzle: Puzzle, best: Run | null): Game => ({
  key,
  board: puzzle.givens,
  elapsedMs: 0,
  hintsUsed: 0,
  status: 'playing',
  best,
})

const faster = (old: Run | null, run: Run): Run => (old && old.ms <= run.ms ? old : run)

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
