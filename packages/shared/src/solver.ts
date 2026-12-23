import { linesOf } from './rules.ts'
import { EMPTY, MOON, SUN, opposite, type Board, type Mark, type Puzzle } from './types.ts'

export type Rule = 'three' | 'balance' | 'sign' | 'line'

/** One forced move, with the cells that prove it. */
export type Deduction = { cell: number; value: Mark; rule: Rule; because: number[] }

/** A solving strategy: finds one forced move, or null when it has nothing to say. */
export type Technique = (puzzle: Puzzle, board: Board) => Deduction | null

const noThreeInARow: Technique = (puzzle, board) => {
  for (const line of linesOf(puzzle.size)) {
    for (let i = 0; i + 2 < line.length; i++) {
      const trio = line.slice(i, i + 3)
      const empty = trio.filter((cell) => board[cell] === EMPTY)
      if (empty.length !== 1) continue
      const because = trio.filter((cell) => cell !== empty[0])
      const mark = board[because[0]] as Mark
      if (board[because[1]] === mark) return { cell: empty[0], value: opposite(mark), rule: 'three', because }
    }
  }
  return null
}

const equalCounts: Technique = (puzzle, board) => {
  for (const line of linesOf(puzzle.size)) {
    const empty = line.find((cell) => board[cell] === EMPTY)
    if (empty === undefined) continue
    for (const mark of [SUN, MOON] as const) {
      const because = line.filter((cell) => board[cell] === mark)
      if (because.length === puzzle.size / 2) return { cell: empty, value: opposite(mark), rule: 'balance', because }
    }
  }
  return null
}

const signs: Technique = (puzzle, board) => {
  for (const { a, b, same } of puzzle.edges) {
    for (const [known, cell] of [[a, b], [b, a]]) {
      const mark = board[known]
      if (mark !== EMPTY && board[cell] === EMPTY) {
        return { cell, value: same ? mark : opposite(mark), rule: 'sign', because: [known] }
      }
    }
  }
  return null
}

/** Tries every legal way to finish a line; a cell that never changes is forced. */
const onlyWayToFinishLine: Technique = (puzzle, board) => {
  for (const line of linesOf(puzzle.size)) {
    if (line.every((cell) => board[cell] !== EMPTY)) continue
    const options = completionsOf(puzzle, board, line)
    if (options.length === 0) continue
    for (let i = 0; i < line.length; i++) {
      if (board[line[i]] !== EMPTY) continue
      const value = options[0][i]
      if (options.every((option) => option[i] === value)) {
        return { cell: line[i], value, rule: 'line', because: line.filter((cell) => cell !== line[i]) }
      }
    }
  }
  return null
}

function completionsOf(puzzle: Puzzle, board: Board, line: number[]): Mark[][] {
  const half = puzzle.size / 2
  const edges = puzzle.edges
    .map((edge) => ({ a: line.indexOf(edge.a), b: line.indexOf(edge.b), same: edge.same }))
    .filter((edge) => edge.a >= 0 && edge.b >= 0)
  const results: Mark[][] = []

  const extend = (marks: Mark[]) => {
    const i = marks.length
    if (i === line.length) {
      if (edges.every((e) => (marks[e.a] === marks[e.b]) === e.same)) results.push(marks)
      return
    }
    const fixed = board[line[i]]
    for (const mark of fixed === EMPTY ? ([SUN, MOON] as const) : [fixed]) {
      if (marks[i - 1] === mark && marks[i - 2] === mark) continue
      if (marks.filter((m) => m === mark).length === half) continue
      extend([...marks, mark])
    }
  }
  extend([])
  return results
}

export const BASIC_TECHNIQUES: Technique[] = [noThreeInARow, signs, equalCounts]
export const ALL_TECHNIQUES: Technique[] = [...BASIC_TECHNIQUES, onlyWayToFinishLine]

export function nextDeduction(puzzle: Puzzle, board: Board, techniques = ALL_TECHNIQUES): Deduction | null {
  for (const technique of techniques) {
    const found = technique(puzzle, board)
    if (found) return found
  }
  return null
}

/**
 * Fills in every forced move. Each move is the only legal one, so when this
 * completes the board, that board is the puzzle's one and only solution.
 */
export function solveByLogic(puzzle: Puzzle, techniques = ALL_TECHNIQUES): Board | null {
  const board = [...puzzle.givens]
  for (let step = nextDeduction(puzzle, board, techniques); step; step = nextDeduction(puzzle, board, techniques)) {
    board[step.cell] = step.value
  }
  return board.includes(EMPTY) ? null : board
}
