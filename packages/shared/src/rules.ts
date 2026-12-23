import { EMPTY, MOON, SUN, type Board, type Puzzle } from './types.ts'

const linesBySize = new Map<number, number[][]>()

/** Every row, then every column, as lists of cell indexes. */
export function linesOf(size: number): number[][] {
  let lines = linesBySize.get(size)
  if (!lines) {
    const range = Array.from({ length: size }, (_, i) => i)
    lines = [
      ...range.map((r) => range.map((c) => r * size + c)),
      ...range.map((c) => range.map((r) => r * size + c)),
    ]
    linesBySize.set(size, lines)
  }
  return lines
}

/** Cells that currently break a rule. Empty cells never count as a break. */
export function findViolations(puzzle: Puzzle, board: Board): Set<number> {
  const bad = new Set<number>()
  const half = puzzle.size / 2

  for (const line of linesOf(puzzle.size)) {
    for (let i = 0; i + 2 < line.length; i++) {
      const run = line.slice(i, i + 3)
      const first = board[run[0]]
      if (first !== EMPTY && run.every((cell) => board[cell] === first)) run.forEach((c) => bad.add(c))
    }
    for (const mark of [SUN, MOON]) {
      const cells = line.filter((cell) => board[cell] === mark)
      if (cells.length > half) cells.forEach((c) => bad.add(c))
    }
  }

  for (const { a, b, same } of puzzle.edges) {
    if (board[a] !== EMPTY && board[b] !== EMPTY && (board[a] === board[b]) !== same) {
      bad.add(a)
      bad.add(b)
    }
  }
  return bad
}

export function isSolved(puzzle: Puzzle, board: Board): boolean {
  return (
    board.length === puzzle.givens.length &&
    board.every((cell) => cell !== EMPTY) &&
    respectsGivens(puzzle, board) &&
    findViolations(puzzle, board).size === 0
  )
}

export function respectsGivens(puzzle: Puzzle, board: Board): boolean {
  return puzzle.givens.every((given, i) => given === EMPTY || board[i] === given)
}
