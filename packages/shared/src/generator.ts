import { seededRandom, shuffled, type Random } from './random.ts'
import { findViolations } from './rules.ts'
import { ALL_TECHNIQUES, BASIC_TECHNIQUES, nextDeduction, solveByLogic } from './solver.ts'
import { EMPTY, MOON, SUN, type Board, type Edge, type Puzzle } from './types.ts'

export type Difficulty = 'easy' | 'medium' | 'hard'

const SIZE = 6

/** LinkedIn's boards start with 4 to 12 cells filled in. Only a hard puzzle could come out with fewer. */
const FEWEST_GIVENS = 4

/**
 * Tuned to LinkedIn's Tango, whose boards start with 4 to 12 cells filled in and lean on five techniques.
 * `spareGivens` are handed back after trimming, which makes a puzzle gentler. `hardSteps` is how many moves
 * may need the hardest technique, trying every way to finish a line: none below hard, and never more than
 * three, so a hard puzzle asks for some thought but is not a slog.
 */
const PROFILES = {
  easy: { edges: 10, spareGivens: 3, techniques: BASIC_TECHNIQUES, hardSteps: [0, 0] },
  medium: { edges: 9, spareGivens: 1, techniques: BASIC_TECHNIQUES, hardSteps: [0, 0] },
  hard: { edges: 8, spareGivens: 1, techniques: ALL_TECHNIQUES, hardSteps: [1, 3] },
} as const

export function generatePuzzle(seed: string, difficulty: Difficulty): Puzzle {
  const [fewest, most] = PROFILES[difficulty].hardSteps
  for (let attempt = 0; ; attempt++) {
    const puzzle = buildPuzzle(seededRandom(`${seed}#${attempt}`), difficulty)
    const steps = hardStepsOf(puzzle)
    if (steps >= fewest && steps <= most) return puzzle
  }
}

/** How many moves need the "only way to finish this line" technique, when the simpler ones are always tried first. */
export function hardStepsOf(puzzle: Puzzle): number {
  const board = [...puzzle.givens]
  let steps = 0
  for (let move = nextDeduction(puzzle, board); move; move = nextDeduction(puzzle, board)) {
    board[move.cell] = move.value
    if (move.rule === 'line') steps++
  }
  return steps
}

function buildPuzzle(random: Random, difficulty: Difficulty): Puzzle {
  const profile = PROFILES[difficulty]
  const solution = fillGrid(random)
  const edges = shuffled(neighbourPairs(), random)
    .slice(0, profile.edges)
    .map(([a, b]): Edge => ({ a, b, same: solution[a] === solution[b] }))
  const givens = [...solution]
  const removed: number[] = []

  for (const cell of shuffled([...solution.keys()], random)) {
    givens[cell] = EMPTY
    if (solveByLogic({ size: SIZE, givens, edges }, profile.techniques)) removed.push(cell)
    else givens[cell] = solution[cell]
  }
  const missing = FEWEST_GIVENS - (givens.length - removed.length)
  for (const cell of removed.slice(0, Math.max(profile.spareGivens, missing))) givens[cell] = solution[cell]
  return { size: SIZE, givens, edges }
}

function neighbourPairs(): [number, number][] {
  const pairs: [number, number][] = []
  for (let cell = 0; cell < SIZE * SIZE; cell++) {
    if (cell % SIZE < SIZE - 1) pairs.push([cell, cell + 1])
    if (cell + SIZE < SIZE * SIZE) pairs.push([cell, cell + SIZE])
  }
  return pairs
}

function fillGrid(random: Random): Board {
  const board: Board = Array(SIZE * SIZE).fill(EMPTY)
  const blank: Puzzle = { size: SIZE, givens: board, edges: [] }

  const fillFrom = (cell: number): boolean => {
    if (cell === board.length) return true
    for (const mark of shuffled([SUN, MOON] as const, random)) {
      board[cell] = mark
      if (findViolations(blank, board).size === 0 && fillFrom(cell + 1)) return true
    }
    board[cell] = EMPTY
    return false
  }
  fillFrom(0)
  return board
}
