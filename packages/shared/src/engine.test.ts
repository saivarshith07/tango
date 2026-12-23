import { describe, expect, it } from 'vitest'
import { DIFFICULTIES, dailyNumber, difficultyOf, levelAfter, levelState, nextLevelAt, parseKey, puzzleFor } from './catalog.ts'
import { generatePuzzle, hardStepsOf } from './generator.ts'
import { overviewOf, streaks } from './progress.ts'
import { getHint } from './hints.ts'
import { findViolations, isSolved } from './rules.ts'
import { BASIC_TECHNIQUES, solveByLogic } from './solver.ts'
import { EMPTY, MOON, SUN, opposite, type Board, type Mark, type Puzzle } from './types.ts'

const blank = (): Puzzle => ({ size: 6, givens: Array(36).fill(EMPTY), edges: [] })
const boardWith = (cells: Record<number, Mark>): Board => blank().givens.map((_, i) => cells[i] ?? EMPTY)

/** Counts solutions by brute force, sharing none of the solver's reasoning. */
function countSolutions(puzzle: Puzzle): number {
  const board = [...puzzle.givens]
  const visit = (cell: number): number => {
    if (cell === board.length) return 1
    if (puzzle.givens[cell] !== EMPTY) return findViolations(puzzle, board).size ? 0 : visit(cell + 1)
    let total = 0
    for (const mark of [SUN, MOON] as const) {
      board[cell] = mark
      if (findViolations(puzzle, board).size === 0) total += visit(cell + 1)
    }
    board[cell] = EMPTY
    return total
  }
  return visit(0)
}

describe('rules', () => {
  it('flags three in a row, across and down', () => {
    expect([...findViolations(blank(), boardWith({ 0: SUN, 1: SUN, 2: SUN }))]).toEqual([0, 1, 2])
    expect([...findViolations(blank(), boardWith({ 0: MOON, 6: MOON, 12: MOON }))]).toEqual([0, 6, 12])
    expect(findViolations(blank(), boardWith({ 0: SUN, 1: SUN, 3: SUN })).size).toBe(0)
  })

  it('does not treat a run as wrapping onto the next row', () => {
    expect(findViolations(blank(), boardWith({ 4: SUN, 5: SUN, 6: SUN })).size).toBe(0)
  })

  it('flags a fourth matching mark in a line', () => {
    expect(findViolations(blank(), boardWith({ 0: SUN, 1: SUN, 3: SUN, 5: SUN })).size).toBe(4)
  })

  it('flags broken = and × signs only once both cells are filled', () => {
    const puzzle = { ...blank(), edges: [{ a: 0, b: 1, same: true }, { a: 2, b: 3, same: false }] }
    expect(findViolations(puzzle, boardWith({ 0: SUN, 2: SUN })).size).toBe(0)
    expect([...findViolations(puzzle, boardWith({ 0: SUN, 1: MOON }))]).toEqual([0, 1])
    expect([...findViolations(puzzle, boardWith({ 2: SUN, 3: SUN }))]).toEqual([2, 3])
  })
})

describe('generator', () => {
  const samples = (['easy', 'medium', 'hard'] as const).flatMap((d) =>
    Array.from({ length: 12 }, (_, i) => ({ name: `${d} ${i}`, difficulty: d, puzzle: generatePuzzle(`t${i}`, d) })),
  )

  it.each(samples)('$name has exactly one solution', ({ puzzle }) => {
    expect(countSolutions(puzzle)).toBe(1)
    expect(isSolved(puzzle, solveByLogic(puzzle)!)).toBe(true)
  })

  it.each(samples)('$name needs the right level of logic', ({ puzzle, difficulty }) => {
    expect(solveByLogic(puzzle, BASIC_TECHNIQUES) === null).toBe(difficulty === 'hard')
  })

  it('repeats the same puzzle for the same seed and differs for another', () => {
    expect(generatePuzzle('a', 'medium')).toEqual(generatePuzzle('a', 'medium'))
    expect(generatePuzzle('a', 'medium')).not.toEqual(generatePuzzle('b', 'medium'))
  })
})

describe('hints', () => {
  const puzzle = generatePuzzle('hints', 'hard')
  const solution = solveByLogic(puzzle)!

  it('lead all the way to the solution', () => {
    const board = [...puzzle.givens]
    for (let hint = getHint(puzzle, board); hint; hint = getHint(puzzle, board)) {
      expect(hint.value).toBe(solution[hint.cell])
      board[hint.cell] = hint.value
    }
    expect(isSolved(puzzle, board)).toBe(true)
  })

  it('point at a mistake before anything else', () => {
    const cell = puzzle.givens.indexOf(EMPTY)
    const board = [...puzzle.givens]
    board[cell] = opposite(solution[cell] as Mark)
    expect(getHint(puzzle, board)).toMatchObject({ cell, value: solution[cell], rule: 'mistake' })
  })
})

describe('catalog', () => {
  it('reads valid keys and rejects the rest', () => {
    expect(parseKey('level:7')).toEqual({ kind: 'level', level: 7 })
    expect(parseKey('daily:2027-02-28')).toEqual({ kind: 'daily', date: '2027-02-28' })
    for (const bad of ['level:0', 'level:-1', 'level:x', 'daily:2027-02-30', 'daily:today', '']) {
      expect(parseKey(bad)).toBeNull()
    }
  })

  it('gets harder with levels and towards the weekend', () => {
    const levels = [10, 11, 30, 31].map((level) => difficultyOf({ kind: 'level', level }))
    expect(levels).toEqual(['easy', 'medium', 'medium', 'hard'])
    const week = ['2026-12-28', '2026-12-30', '2027-01-02'].map((date) => difficultyOf({ kind: 'daily', date }))
    expect(week).toEqual(['easy', 'medium', 'hard'])
  })

  it("keeps to LinkedIn's range: 4 to 12 cells filled in, and a hard puzzle needs one to three hard steps", () => {
    const puzzles = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => puzzleFor({ kind: 'level', level: from + i }))
    const filled = (puzzle: Puzzle) => puzzle.givens.filter((cell) => cell !== EMPTY).length
    for (const puzzle of [...puzzles(1, 30), ...puzzles(31, 90)]) {
      expect(filled(puzzle)).toBeGreaterThanOrEqual(4)
      expect(filled(puzzle)).toBeLessThanOrEqual(12)
    }
    expect(puzzles(1, 30).map(hardStepsOf).every((steps) => steps === 0)).toBe(true)
    expect(puzzles(31, 90).map(hardStepsOf).every((steps) => steps >= 1 && steps <= 3)).toBe(true)
  })

  it('finds the next level at each difficulty', () => {
    const next = (level: number, skipped: number[] = []) => DIFFICULTIES.map((d) => nextLevelAt(d, { level, skipped }))
    expect(next(1)).toEqual([1, 11, 31])
    expect(next(12, [3, 4])).toEqual([3, 12, 31])
    expect(next(40, [20])).toEqual([null, 20, 40])
  })

  it('shows levels below a chosen start as done, and other skipped ones as open', () => {
    const upTo = (n: number, solved: number[]) => Array.from({ length: n }, (_, i) => i + 1).filter((level) => !solved.includes(level))
    const pro = { level: 31, startLevel: 31, skipped: upTo(30, [5]) }
    expect([5, 6, 30, 31, 32].map((level) => levelState(level, pro))).toEqual(['solved', 'passed', 'passed', 'current', 'locked'])
    const jumped = { level: 12, startLevel: 1, skipped: upTo(10, []) }
    expect([3, 11, 12, 13, 31].map((level) => levelState(level, jumped))).toEqual(['open', 'solved', 'current', 'locked', 'open'])
  })

  it('moves on to a skipped level, or past the solved ones', () => {
    expect(levelAfter(3, { level: 32, skipped: [4, 5] })).toBe(4)
    expect(levelAfter(5, { level: 32, skipped: [4] })).toBe(32)
  })

  it('numbers daily puzzles from the first day', () => {
    expect(dailyNumber('2026-12-23')).toBe(1)
    expect(dailyNumber('2027-01-01')).toBe(10)
  })

  it('builds any puzzle quickly', () => {
    const start = performance.now()
    for (let level = 31; level <= 60; level++) puzzleFor({ kind: 'level', level })
    expect((performance.now() - start) / 30).toBeLessThan(250)
  })
})

describe('progress', () => {
  const today = '2027-01-10'

  it('works out the level, the skipped levels and today from what is solved', () => {
    const none = overviewOf({ solved: [], startLevel: 1, daily: null }, today)
    expect(none).toMatchObject({ level: 1, skipped: [], daily: { key: 'daily:2027-01-10', number: 19, status: 'new', elapsedMs: 0 } })
    const some = overviewOf({ solved: ['level:1', 'level:3', 'daily:2027-01-10'], startLevel: 1, daily: { status: 'solved', elapsedMs: 7000 } }, today)
    expect(some).toMatchObject({ level: 4, skipped: [2], daily: { status: 'solved', elapsedMs: 7000 }, streak: { current: 1 } })
    expect(overviewOf({ solved: ['level:2'], startLevel: 11, daily: null }, today)).toMatchObject({ level: 11, startLevel: 11, skipped: [1, 3, 4, 5, 6, 7, 8, 9, 10] })
    expect(overviewOf({ solved: ['level:99999'], startLevel: 1, daily: null }, today).level).toBe(99_999)
  })

  it('counts a streak back from today or yesterday, and remembers the best', () => {
    expect(streaks([], 10)).toEqual({ current: 0, best: 0 })
    expect(streaks([8, 9, 10], 10)).toEqual({ current: 3, best: 3 })
    expect(streaks([8, 9], 10)).toEqual({ current: 2, best: 2 })
    expect(streaks([7, 8], 10)).toEqual({ current: 0, best: 2 })
    expect(streaks([1, 2, 3, 9, 10], 10)).toEqual({ current: 2, best: 3 })
  })
})
